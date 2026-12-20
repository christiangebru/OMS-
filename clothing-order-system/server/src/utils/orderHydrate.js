import { prisma } from "../db/prisma.js";
import { orderDisplayName } from "./stock.js";
import { s } from "./serialize.js";
import { operationalItemBarcode, operationalPartBarcode } from "./barcode.js";
import { storedImagePath } from "./publicImage.js";
import { deriveCurrentStage, nextExpectedStage, resolveStageSequence } from "./stageSequence.js";
import { boardStatusFrom } from "./stageTimeline.js";
import { workerNamesByStage } from "./workerPlan.js";
import { canonicalStage } from "../constants/production.js";
import { isGarmentCompleteStage, isTopLevelItem, parentReadyForAssembly } from "./productionModel.js";
import {
  itemOffSiteStages,
  isOutsourcedRoute,
  offSiteTripSummary,
  openOffSiteCheckpoint
} from "./offSite.js";

export function balanceRemaining(order) {
  const total = Number(order.totalAgreedPrice) || 0;
  const deposit = Number(order.depositPaid) || 0;
  return Math.max(0, total - deposit);
}

function buildCustomerSummary(customer, order) {
  return customer
    ? {
        _id: customer.id,
        name: orderDisplayName(order, customer),
        phone: order?.forStock ? "" : customer.phone,
        secondaryPhone: customer.secondaryPhone,
        trusted: Boolean(customer.trusted)
      }
    : null;
}

/**
 * Attach customer, items (+ images), balanceRemaining, and optional checkpoints
 * to a single order record.
 */
export async function hydrateOrder(order, { includeCheckpoints = true } = {}) {
  if (!order) return null;

  const [customer, items] = await Promise.all([
    order.customerId
      ? prisma.customer.findUnique({ where: { id: order.customerId } })
      : Promise.resolve(null),
    prisma.orderItem.findMany({
      where: { order: order.id },
      orderBy: { createdAt: "asc" }
    })
  ]);
  if (!order.group && order.groupId) {
    order.group = await prisma.orderGroup.findUnique({ where: { id: order.groupId } });
  }

  const itemIds = items.map((i) => i.id);
  const [images, checkpoints, assignments] = await Promise.all([
    itemIds.length
      ? prisma.orderItemImage.findMany({
          where: { orderItemId: { in: itemIds } },
          orderBy: [{ sortOrder: "asc" }, { uploadedAt: "asc" }]
        })
      : Promise.resolve([]),
    includeCheckpoints && itemIds.length
      ? prisma.stageCheckpoint.findMany({
          where: { orderItemId: { in: itemIds } },
          orderBy: { checkedInAt: "asc" }
        })
      : Promise.resolve([]),
    includeCheckpoints && itemIds.length
      ? prisma.staffAssignment.findMany({
          where: { orderItemId: { in: itemIds }, completedAt: null },
          include: { staff: true }
        })
      : Promise.resolve([])
  ]);

  const presence = await itemPresence(items, checkpoints, assignments);
  return assembleOrder(order, customer, items, images, checkpoints, presence);
}

/**
 * Batched hydration for lists — 4 queries total regardless of order count
 * (avoids the N+1 the audit flagged on GET /api/orders). Checkpoints omitted
 * to match the previous list contract.
 */
export async function hydrateOrders(orders) {
  if (!orders.length) return [];

  const orderIds = orders.map((o) => o.id);
  const customerIds = [...new Set(orders.map((o) => o.customerId).filter(Boolean))];

  const [customers, items] = await Promise.all([
    customerIds.length
      ? prisma.customer.findMany({ where: { id: { in: customerIds } } })
      : Promise.resolve([]),
    prisma.orderItem.findMany({
      where: { order: { in: orderIds } },
      orderBy: { createdAt: "asc" }
    })
  ]);

  const allItemIds = items.map((i) => i.id);
  const [images, listCheckpoints] = await Promise.all([
    allItemIds.length
      ? prisma.orderItemImage.findMany({
          where: { orderItemId: { in: allItemIds } },
          orderBy: [{ sortOrder: "asc" }, { uploadedAt: "asc" }]
        })
      : Promise.resolve([]),
    allItemIds.length
      ? prisma.stageCheckpoint.findMany({
          where: { orderItemId: { in: allItemIds } },
          select: { orderItemId: true, stage: true, checkedInAt: true, checkedOutAt: true }
        })
      : Promise.resolve([])
  ]);

  const customerById = new Map(customers.map((c) => [c.id, c]));
  const itemsByOrder = groupBy(items, (it) => it.order);
  const imagesByItem = groupBy(images, (img) => img.orderItemId);
  const groupIds = [...new Set(orders.map((o) => o.groupId).filter(Boolean))];
  const groups = groupIds.length
    ? await prisma.orderGroup.findMany({ where: { id: { in: groupIds } } })
    : [];
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const completeSet = new Set(
    listCheckpoints.filter((c) => c.checkedOutAt && isGarmentCompleteStage(c.stage)).map((c) => c.orderItemId)
  );
  const listStage = listStages(items, listCheckpoints);

  return orders.map((order) => {
    const hydrated = assembleOrder(
      { ...order, group: groupById.get(order.groupId) || order.group || null },
      customerById.get(order.customerId) || null,
      itemsByOrder.get(order.id) || [],
      imagesForItems(itemsByOrder.get(order.id) || [], imagesByItem),
      [],
      new Map()
    );
    for (const it of hydrated.items || []) {
      const st = listStage.get(it._id);
      if (!it.currentStage) it.currentStage = st?.stage || null;
      // Scanned out of that step and waiting for the next one.
      it.stageDone = Boolean(st?.done);
    }
    const garments = (hydrated.items || []).filter((it) => isTopLevelItem(it));
    const completed = garments.filter((g) => completeSet.has(g._id)).length;
    const ready =
      (garments.length > 0 && completed === garments.length) ||
      ["ready_to_pack", "ready_for_pickup", "completed", "delivered"].includes(order.productionStatus);
    return {
      ...hydrated,
      completion: {
        completed,
        total: garments.length,
        readyToPack: ready
      }
    };
  });
}

/**
 * Where each garment is, cheaply, for the order list: the station it is at
 * now, else the last step it finished, else "RECEIVED". A garment made in
 * parts that has not been joined yet shows where its parts are.
 */
function listStages(items, checkpoints) {
  const byItem = groupBy(checkpoints, (c) => c.orderItemId);
  const own = (id) => {
    const cps = byItem.get(id) || [];
    const open = cps.find((c) => c.checkedInAt && !c.checkedOutAt);
    if (open) return { stage: open.stage, done: false };
    const last = cps
      .filter((c) => c.checkedOutAt && c.stage !== "RECEIVED")
      .sort((a, b) => new Date(b.checkedOutAt) - new Date(a.checkedOutAt))[0];
    if (last) return { stage: last.stage, done: !isGarmentCompleteStage(last.stage) };
    return cps.length ? { stage: "RECEIVED", done: false } : null;
  };
  const out = new Map();
  for (const it of items) {
    let stage = own(it.id);
    if (!stage || stage.stage === "RECEIVED") {
      const parts = items.filter((p) => p.parentItemId === it.id && !p.assembledAt);
      const partStage = parts.map((p) => own(p.id)).find((st) => st && st.stage !== "RECEIVED");
      if (partStage) stage = partStage;
    }
    if (stage) out.set(it.id, stage);
  }
  return out;
}

function imagesForItems(items, imagesByItem) {
  const out = [];
  for (const it of items) out.push(...(imagesByItem.get(it.id) || []));
  return out;
}

async function itemPresence(items, checkpoints, assignments) {
  const cpsByItem = groupBy(checkpoints, (cp) => cp.orderItemId);
  const asgByItem = groupBy(assignments, (a) => a.orderItemId);
  const map = new Map();
  const staffIds = [...new Set(checkpoints.map((c) => c.checkedInByStaffId).filter(Boolean))];
  const staffById = new Map(
    (staffIds.length ? await prisma.staff.findMany({ where: { id: { in: staffIds } } }) : []).map((st) => [st.id, st])
  );
  for (const it of items) {
    const { stageSequence, offSiteStages } = await resolveStageSequence(it.clothingType, it.clothingCode, it.skipStages);
    const itemOff = itemOffSiteStages(it, offSiteStages);
    const cps = cpsByItem.get(it.id) || [];
    const nextStage = nextExpectedStage(cps, stageSequence, itemOff);
    // The worker who has it now (at a station), else the one planned for its next step.
    const open = cps.find((c) => c.checkedInAt && !c.checkedOutAt && c.stage !== "OFF_SITE");
    const own = asgByItem.get(it.id) || [];
    const assignment =
      (open && own.find((a) => a.stage === open.stage)) || own.find((a) => a.stage === nextStage) || null;
    const parts = items.filter((p) => p.parentItemId === it.id);
    // Who did each step (the garment's and its parts' scans), kept for good.
    const names = workerNamesByStage(
      [...cps, ...parts.flatMap((p) => cpsByItem.get(p.id) || [])],
      staffById
    );
    const doneBy = stageSequence
      .filter((st) => names.has(canonicalStage(st) || st))
      .map((st) => ({ stage: st, name: names.get(canonicalStage(st) || st) }));
    map.set(it.id, {
      doneBy,
      currentStage: deriveCurrentStage(cps, stageSequence, itemOff),
      nextStage,
      boardStatus: boardStatusFrom({
        checkpoints: cps,
        assignment,
        location: cps.some((c) => c.stage === "OFF_SITE" && c.checkedInAt && !c.checkedOutAt)
          ? "off_site"
          : "in_shop"
      }),
      workerName: assignment?.staff?.name || null,
      outsourced: isOutsourcedRoute(stageSequence, itemOff),
      // Outsourced and not back yet: no label exists for it yet.
      awaitingMaker:
        isOutsourcedRoute(stageSequence, itemOff) &&
        !isGarmentCompleteStage(deriveCurrentStage(cps, stageSequence, itemOff)),
      offSiteTrip: offSiteTripSummary(openOffSiteCheckpoint(cps)),
      readyForAssembly: parts.length
        ? parentReadyForAssembly(parts, cpsByItem, stageSequence) && !it.assembledAt
        : false
    });
  }
  return map;
}

function assembleOrder(order, customer, items, images, checkpoints, presence = new Map()) {
  const imagesByItem = groupBy(images, (img) => img.orderItemId);
  const checkpointsByItem = groupBy(checkpoints, (cp) => cp.orderItemId);

  const hydratedItems = items.map((it) => {
    const imgs = (imagesByItem.get(it.id) || []).map((img) =>
      s({ ...img, imageUrl: storedImagePath(img.imageUrl) })
    );
    const ops = presence.get(it.id) || {};
    const idx = it.itemIndex || 1;
    const labelBarcode =
      it.itemKind === "part"
        ? operationalPartBarcode(order.orderId, idx, it.partCode, it.barcodeValue)
        : operationalItemBarcode(order.orderId, idx, it.barcodeValue);
    return {
      ...s(it),
      images: imgs,
      stageCheckpoints: (checkpointsByItem.get(it.id) || []).map(s),
      imagePath: imgs[0]?.imageUrl || "",
      currentStage: ops.currentStage ?? null,
      nextStage: ops.nextStage ?? null,
      boardStatus: ops.boardStatus ?? null,
      workerName: ops.workerName ?? null,
      doneBy: ops.doneBy || [],
      outsourced: Boolean(ops.outsourced),
      awaitingMaker: Boolean(ops.awaitingMaker),
      offSiteTrip: ops.offSiteTrip ?? null,
      labelBarcode,
      readyForAssembly: Boolean(ops.readyForAssembly)
    };
  });

  for (const it of hydratedItems) {
    it.parts = hydratedItems.filter((p) => p.parentItemId === it._id);
  }

  const garments = hydratedItems.filter((it) => isTopLevelItem({ ...it, parentItemId: it.parentItemId, itemKind: it.itemKind }));
  const completedCount = garments.filter((g) => isGarmentCompleteStage(g.currentStage)).length;
  const completion = {
    completed: completedCount,
    total: garments.length,
    readyToPack: garments.length > 0 && completedCount === garments.length
  };

  return {
    ...s(order),
    customer: buildCustomerSummary(customer, { ...order, items: hydratedItems }),
    customerName: orderDisplayName({ ...order, items: hydratedItems }, customer),
    customerPhone: order.forStock ? "" : customer?.phone || "",
    items: hydratedItems,
    completion,
    balanceRemaining: balanceRemaining(order),
    group: order.group
      ? {
          _id: order.group.id,
          name: order.group.name,
          responsibleName: order.group.responsibleName,
          responsiblePhone: order.group.responsiblePhone,
          sharedDueDate: order.group.sharedDueDate,
          sharedPriority: order.group.sharedPriority
        }
      : order.groupId
        ? { _id: order.groupId, name: order.groupCode || "" }
        : null
  };
}

function groupBy(arr, keyFn) {
  const map = new Map();
  for (const el of arr) {
    const k = keyFn(el);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(el);
  }
  return map;
}
