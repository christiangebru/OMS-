import { Router } from "express";
import { body, param, query, validationResult } from "express-validator";
import { prisma } from "../db/prisma.js";
import { lockOrder } from "../utils/orderLock.js";
import { checkOrderDates } from "../utils/shopDate.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCapability } from "../middleware/permissions.js";
import { isRecordId } from "../utils/recordId.js";
import { generateOrderId, computeEstimatedCompletion } from "../utils/orderId.js";
import { refreshStatisticSnapshot } from "../utils/stats.js";
import { DEFAULT_TENANT_ID } from "../config/tenant.js";
import { normalizePhone, phoneVariants } from "../utils/migrateHelpers.js";
import {
  ProductionStatus,
  OrderPriority,
  NeckType,
  HandType,
  SizeCategory,
  PartLabelMode,
    ItemKind,
    ItemAudience,
    ItemSetChoice
} from "../constants/production.js";
import { generateOrderBarcodeValue, operationalItemBarcode, operationalPartBarcode } from "../utils/barcode.js";
import { buildSingleLabelPdf, buildBatchLabelPdf } from "../utils/labelPdf.js";
import { hydrateOrder, hydrateOrders } from "../utils/orderHydrate.js";
import { autoPlanOrder } from "../utils/workerPlan.js";
import {
  createItemsForOrder,
  replaceItemsForOrder,
  upsertItemsForOrder
} from "../utils/orderItemsWrite.js";
import { isTopLevelItem, partLabel } from "../utils/productionModel.js";
import { PAYMENT_METHODS, recordPayment } from "../utils/payments.js";
import { hasCapability } from "../middleware/permissions.js";
import { resolveStageSequence } from "../utils/stageSequence.js";
import { cutSize } from "../utils/fabric.js";
import { estimateOrder, isReturningCustomer, loadPricing, orderDiscount } from "../utils/pricing.js";
import { DENSITIES, EMBROIDERY_TYPE_KEYS } from "../utils/payroll.js";
import { batchTitle, expandStockItems, orderDisplayName, stockCustomerId } from "../utils/stock.js";

const router = Router();
router.use(requireAuth);

const GENDERS = ["female", "male", "kids"];

/**
 * Validate order-item payloads at the API boundary so invalid enum values
 * produce a clear 400 instead of a database-level error.
 */
function validateItems(items) {
  if (!Array.isArray(items) || items.length < 1) {
    return { ok: false, message: "At least one item is required" };
  }
  for (const [i, it] of items.entries()) {
    const label = `items[${i}]`;
    if (!it || typeof it !== "object") {
      return { ok: false, message: `${label} must be an object` };
    }
    for (const f of ["clothingCode", "clothingType", "fabricType", "color"]) {
      if (typeof it[f] !== "string" || !it[f].trim()) {
        return { ok: false, message: `${label}.${f} is required` };
      }
    }
    if (
      it.quantity !== undefined &&
      (!Number.isFinite(Number(it.quantity)) || Number(it.quantity) < 1)
    ) {
      return { ok: false, message: `${label}.quantity must be a number >= 1` };
    }
    if (it.itemKind && !ItemKind.includes(it.itemKind)) {
      return { ok: false, message: `${label}.itemKind must be one of: ${ItemKind.join(", ")}` };
    }
    if (it.audience && !ItemAudience.includes(it.audience)) {
      return { ok: false, message: `${label}.audience must be one of: ${ItemAudience.join(", ")}` };
    }
    if (it.setChoice && !ItemSetChoice.includes(it.setChoice)) {
      return { ok: false, message: `${label}.setChoice must be one of: ${ItemSetChoice.join(", ")}` };
    }
    const kind = it.itemKind || "garment";
    const neck = it.neckType || (kind === "accessory" ? "oval" : it.neckType);
    const hand = it.handType || (kind === "accessory" ? "normal" : it.handType);
    const size = it.size || (kind === "accessory" ? "adult" : it.size);
    if (!NeckType.includes(neck)) {
      return { ok: false, message: `${label}.neckType must be one of: ${NeckType.join(", ")}` };
    }
    if (!HandType.includes(hand)) {
      return { ok: false, message: `${label}.handType must be one of: ${HandType.join(", ")}` };
    }
    if (!SizeCategory.includes(size)) {
      return { ok: false, message: `${label}.size must be one of: ${SizeCategory.join(", ")}` };
    }
    if (it.embroideryType && !EMBROIDERY_TYPE_KEYS.includes(it.embroideryType)) {
      return { ok: false, message: `${label}.embroideryType must be one of: ${EMBROIDERY_TYPE_KEYS.join(", ")}` };
    }
    if (it.embroideryDensity && !DENSITIES.includes(it.embroideryDensity)) {
      return { ok: false, message: `${label}.embroideryDensity must be one of: ${DENSITIES.join(", ")}` };
    }
    for (const f of ["embroideryWidthCm", "embroideryLengthCm"]) {
      const v = it[f];
      if (v !== undefined && v !== null && v !== "" && (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 1000)) {
        return { ok: false, message: `${label}.${f} must be a number of centimetres` };
      }
    }
    if (it.measurements && !GENDERS.includes(it.measurements.gender)) {
      return {
        ok: false,
        message: `${label}.measurements.gender must be one of: ${GENDERS.join(", ")}`
      };
    }
  }
  return { ok: true };
}

function garmentKind(type) {
  const t = String(type || "").toLowerCase();
  if (/shirt|top/.test(t)) return "shirt";
  if (/pant|trouser/.test(t)) return "trouser";
  return "other";
}

function validateMensGarmentSet(set, items) {
  if (!set) return { ok: true };
  const kinds = items.map((it) => garmentKind(it.clothingType));
  const shirts = kinds.filter((k) => k === "shirt").length;
  const trousers = kinds.filter((k) => k === "trouser").length;
  if (set === "shirt") {
    if (shirts < 1 || trousers > 0) {
      return { ok: false, message: "Men's shirt-only orders must include a shirt and no trouser item" };
    }
  } else if (set === "trouser") {
    if (trousers < 1 || shirts > 0) {
      return { ok: false, message: "Men's trouser-only orders must include a trouser and no shirt item" };
    }
  } else if (set === "both") {
    if (shirts < 1 || trousers < 1) {
      return { ok: false, message: "Men's shirt + trouser orders must include both garments" };
    }
  }
  return { ok: true };
}

/** Centimetres from the form: undefined = not sent, "" / null = cleared. */
function cmOrNull(v) {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  return Math.round(Number(v));
}

function normalizeItemPayload(item) {
  const qty = Number(item.quantity) || 1;
  const unitPrice = Number(item.unitPrice) || 0;
  const productionDays = Math.max(1, Number(item.productionDays) || 3);
  const difficultyLevel = Math.min(5, Math.max(1, Number(item.difficultyLevel) || 3));
  const measurements = item.measurements
    ? {
        gender: item.measurements.gender,
        vest: item.measurements.vest ? String(item.measurements.vest).trim() : "",
        height: item.measurements.height ? String(item.measurements.height).trim() : "",
        breast: item.measurements.breast ? String(item.measurements.breast).trim() : "",
        waist: item.measurements.waist ? String(item.measurements.waist).trim() : "",
        shoulder: item.measurements.shoulder ? String(item.measurements.shoulder).trim() : "",
        arm: item.measurements.arm ? String(item.measurements.arm).trim() : "",
        chest: item.measurements.chest ? String(item.measurements.chest).trim() : "",
        inseam: item.measurements.inseam ? String(item.measurements.inseam).trim() : "",
        neck: item.measurements.neck ? String(item.measurements.neck).trim() : "",
        armhole: item.measurements.armhole ? String(item.measurements.armhole).trim() : "",
        wrist: item.measurements.wrist ? String(item.measurements.wrist).trim() : "",
        bicep: item.measurements.bicep ? String(item.measurements.bicep).trim() : "",
        thigh: item.measurements.thigh ? String(item.measurements.thigh).trim() : "",
        rise: item.measurements.rise ? String(item.measurements.rise).trim() : "",
        hem: item.measurements.hem ? String(item.measurements.hem).trim() : "",
        bodiceLength: item.measurements.bodiceLength ? String(item.measurements.bodiceLength).trim() : "",
        skirtLength: item.measurements.skirtLength ? String(item.measurements.skirtLength).trim() : ""
      }
    : undefined;

  return {
    clothingCode: String(item.clothingCode).trim(),
    clothingType: String(item.clothingType).trim(),
    fabricType: String(item.fabricType).trim(),
    color: String(item.color).trim(),
    innerFabricColor: item.innerFabricColor != null ? String(item.innerFabricColor).trim().slice(0, 40) : undefined,
    length: ["full", "short"].includes(item.length) ? item.length : item.length === "" ? "" : undefined,
    quantity: qty,
    notes: item.notes ? String(item.notes) : "",
    ownFabric: item.ownFabric !== undefined ? item.ownFabric === true || item.ownFabric === "true" : undefined,
    tiletColor: item.tiletColor !== undefined ? String(item.tiletColor || "").trim().slice(0, 60) : undefined,
    tiletPattern: item.tiletPattern !== undefined ? String(item.tiletPattern || "").trim().slice(0, 60) : undefined,
    // Who wears it, when not the customer (undefined = not sent: an edit keeps it).
    wearerName: item.wearerName !== undefined ? String(item.wearerName || "").trim().slice(0, 60) : undefined,
    neckType: item.neckType || "oval",
    handType: item.handType || "normal",
    size: item.size || "adult",
    audience: item.audience != null && item.audience !== "" ? String(item.audience) : undefined,
    setChoice: item.setChoice != null && item.setChoice !== "" ? String(item.setChoice) : undefined,
    measurements,
    productionDays,
    unitPrice,
    lineTotal: unitPrice * qty,
    // fabricCost is replaced by the server's estimate on create.
    fabricCost: item.fabricCost,
    // Size chosen by hand (empty = picked from the measurements), and meters for a custom cut.
    fabricSize: ["S", "M", "L", "XL", "custom"].includes(item.fabricSize) ? item.fabricSize : undefined,
    fabricMeters: item.fabricMeters,
    difficultyLevel,
    itemKind: item.itemKind || undefined,
    // Pay specs (undefined = not sent: an edit keeps what is stored).
    embroideryType: item.embroideryType !== undefined ? String(item.embroideryType || "") : undefined,
    embroideryDensity: item.embroideryDensity !== undefined ? String(item.embroideryDensity || "") : undefined,
    embroideryWidthCm: cmOrNull(item.embroideryWidthCm),
    embroideryLengthCm: cmOrNull(item.embroideryLengthCm),
    partCode: item.partCode ? String(item.partCode).toUpperCase() : "",
    offSiteStages: Array.isArray(item.offSiteStages) ? item.offSiteStages.map(String) : undefined,
    id: item.id || item._id || undefined,
    _id: item._id || item.id || undefined,
    _selectedPartCodes: Array.isArray(item.selectedPartCodes)
      ? item.selectedPartCodes
      : Array.isArray(item.partCodes)
        ? item.partCodes
        : [],
    _partLabelMode: item.partLabelMode || undefined,
    _priceSent: item.unitPrice != null && item.unitPrice !== "",
    _imageUrls: Array.isArray(item.images)
      ? item.images
          .map((img) => (typeof img === "string" ? { imageUrl: img } : img))
          .filter((img) => img?.imageUrl)
      : item.imagePath
        ? [{ imageUrl: String(item.imagePath), caption: "" }]
        : []
  };
}

async function resolveGroup(reqBody, client) {
  if (reqBody.groupId) {
    const group = await client.orderGroup.findFirst({
      where: { id: reqBody.groupId, tenantId: DEFAULT_TENANT_ID }
    });
    if (!group) throw Object.assign(new Error("Order group not found"), { status: 400 });
    return group;
  }
  return null;
}

async function resolveCustomerId(reqBody, client) {
  if (reqBody.customerId) {
    const existing = await client.customer.findFirst({
      where: { id: reqBody.customerId, tenantId: DEFAULT_TENANT_ID }
    });
    if (!existing) throw Object.assign(new Error("Customer not found"), { status: 400 });
    return existing.id;
  }

  if (reqBody.customerName && reqBody.customerPhone) {
    const phone = normalizePhone(reqBody.customerPhone);
    const customer = await client.customer.findFirst({
      where: { tenantId: DEFAULT_TENANT_ID, phone: { in: phoneVariants(phone) } },
      orderBy: { createdAt: "asc" }
    });
    // Families share phones: a known number never renames its customer.
    if (customer) return customer.id;
    const created = await client.customer.create({
      data: {
        tenantId: DEFAULT_TENANT_ID,
        name: String(reqBody.customerName).trim(),
        phone,
        secondaryPhone: reqBody.secondaryPhone ? normalizePhone(reqBody.secondaryPhone) : ""
      }
    });
    return created.id;
  }

  throw Object.assign(new Error("customerId or customerName+customerPhone required"), {
    status: 400
  });
}

async function logProduction(userId, order, action, fromStatus, toStatus, notes = "", client) {
  await client.productionLog.create({
    data: {
      orderId: order.orderId,
      mongoOrderId: order.id,
      userId: userId || null,
      action,
      fromStatus,
      toStatus,
      notes
    }
  });
}

router.get(
  "/",
  query("q").optional().isString(),
  query("status").optional().isIn(ProductionStatus),
  query("clothingType").optional().isString(),
  query("due").optional().isIn(["overdue", "today", "week"]),
  query("priority").optional().isIn(OrderPriority),
  async (req, res) => {
    const { q, status, clothingType, due, priority } = req.query;
    const where = { tenantId: DEFAULT_TENANT_ID };
    if (status) where.productionStatus = status;
    if (priority) where.priority = priority;

    if (clothingType) {
      const itemOrders = await prisma.orderItem.findMany({
        where: { clothingType: { contains: clothingType, mode: "insensitive" } },
        select: { order: true }
      });
      where.id = { in: [...new Set(itemOrders.map((o) => o.order))] };
    }

    if (q) {
      const customers = await prisma.customer.findMany({
        where: {
          tenantId: DEFAULT_TENANT_ID,
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { phone: { contains: q, mode: "insensitive" } }
          ]
        },
        select: { id: true }
      });
      const customerIds = customers.map((c) => c.id);
      const itemOrders = await prisma.orderItem.findMany({
        where: {
          OR: [
            { clothingType: { contains: q, mode: "insensitive" } },
            { barcodeValue: { contains: q, mode: "insensitive" } },
            { clothingCode: { contains: q, mode: "insensitive" } }
          ]
        },
        select: { order: true }
      });
      const matchingGroups = await prisma.orderGroup.findMany({
        where: {
          tenantId: DEFAULT_TENANT_ID,
          name: { contains: q, mode: "insensitive" }
        },
        select: { id: true }
      });
      where.OR = [
        { orderId: { contains: q, mode: "insensitive" } },
        { barcodeValue: { contains: q, mode: "insensitive" } },
        { groupCode: { contains: q, mode: "insensitive" } },
        { customerId: { in: customerIds } },
        { id: { in: [...new Set(itemOrders.map((o) => o.order))] } },
        { groupId: { in: matchingGroups.map((g) => g.id) } }
      ];
    }

    if (due) {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const endToday = new Date(start);
      endToday.setDate(endToday.getDate() + 1);
      const endWeek = new Date(start);
      endWeek.setDate(endWeek.getDate() + 7);
      const open = { cancelledAt: null, productionStatus: { notIn: ["delivered"] } };
      if (due === "overdue") {
        where.AND = [...(where.AND || []), { requiredCompletionDate: { lt: start } }, open];
      } else if (due === "today") {
        where.AND = [
          ...(where.AND || []),
          { requiredCompletionDate: { gte: start, lt: endToday } },
          open
        ];
      } else if (due === "week") {
        where.AND = [
          ...(where.AND || []),
          { requiredCompletionDate: { gte: start, lt: endWeek } },
          open
        ];
      }
    }

    const orders = await prisma.order.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 500
    });
    res.json(await hydrateOrders(orders));
  }
);

router.get("/:orderId/barcode-label", param("orderId").notEmpty(), async (req, res) => {
  const order = await prisma.order.findUnique({ where: { orderId: req.params.orderId } });
  if (!order) return res.status(404).json({ message: "Order not found" });
  const customer = order.customerId
    ? await prisma.customer.findUnique({ where: { id: order.customerId } })
    : null;
  const pdf = await buildSingleLabelPdf({
    barcodeValue: order.barcodeValue,
    title: order.orderId,
    subtitle: orderDisplayName(order, customer)
  });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="order-${order.orderId}-label.pdf"`);
  res.send(pdf);
});

router.get("/:orderId/barcode-labels/batch", param("orderId").notEmpty(), async (req, res) => {
  const order = await prisma.order.findUnique({ where: { orderId: req.params.orderId } });
  if (!order) return res.status(404).json({ message: "Order not found" });
  const items = await prisma.orderItem.findMany({
    where: { order: order.id },
    orderBy: [{ itemIndex: "asc" }, { createdAt: "asc" }]
  });
  const labels = [
    {
      barcodeValue: order.barcodeValue,
      title: order.orderId,
      subtitle: "Order",
      size: "standard"
    }
  ];
  const top = items.filter((it) => isTopLevelItem(it));
  for (const it of top) {
    labels.push({
      barcodeValue: operationalItemBarcode(order.orderId, it.itemIndex || 1, it.barcodeValue),
      title: it.clothingType,
      subtitle: `${order.orderId} · ${it.clothingCode}`,
      size: it.itemKind === "accessory" ? "compact" : "standard"
    });
    const parts = items.filter((p) => p.parentItemId === it.id && p.printPartLabel);
    for (const part of parts) {
      labels.push({
        barcodeValue: operationalPartBarcode(
          order.orderId,
          it.itemIndex || 1,
          part.partCode,
          part.barcodeValue
        ),
        title: partLabel(part.partCode),
        subtitle: operationalItemBarcode(order.orderId, it.itemIndex || 1, it.barcodeValue),
        size: "compact"
      });
    }
  }
  const pdf = await buildBatchLabelPdf(labels);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `inline; filename="order-${order.orderId}-item-labels.pdf"`
  );
  res.send(pdf);
});

router.get("/:orderId", param("orderId").notEmpty(), async (req, res) => {
  const order = await prisma.order.findUnique({ where: { orderId: req.params.orderId } });
  if (!order) return res.status(404).json({ message: "Order not found" });
  res.json({ ...(await hydrateOrder(order)), priceChanges: await priceChanges(order.id) });
});

async function priceChanges(orderDbId) {
  const logs = await prisma.productionLog.findMany({
    where: { mongoOrderId: orderDbId, action: "price_change" },
    orderBy: { createdAt: "asc" },
    include: { user: { select: { name: true } } }
  });
  return logs.map((l) => ({ at: l.createdAt, from: l.metadata?.from ?? 0, to: l.metadata?.to ?? 0, reason: l.notes, by: l.user?.name || "" }));
}

/** Call an order off. Nothing is deleted: payments and workers' pay stay on record. */
router.post(
  "/:orderId/cancel",
  requireCapability("orders.delete"),
  param("orderId").notEmpty(),
  body("reason").trim().notEmpty().withMessage("Say why it is cancelled"),
  body("refund").optional().isFloat({ min: 0 }),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ message: errors.array()[0].msg, errors: errors.array() });
    const order = await prisma.order.findUnique({ where: { orderId: req.params.orderId } });
    if (!order) return res.status(404).json({ message: "Order not found" });
    if (order.cancelledAt) return res.status(400).json({ message: "This order is already cancelled." });
    const refund = Number(req.body.refund) || 0;
    if (refund > (order.depositPaid || 0)) {
      return res.status(400).json({ message: `Only ${order.depositPaid || 0} has been paid on this order.` });
    }
    await prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: order.id },
        data: { cancelledAt: new Date(), cancelReason: String(req.body.reason).trim().slice(0, 200), lastUpdatedBy: req.user.id }
      });
      if (refund) await recordPayment(order, { amount: -refund, note: "Refund (cancelled)", userId: req.user.id }, tx);
      await logProduction(req.user.id, order, "cancelled", order.productionStatus, order.productionStatus, req.body.reason, tx);
    });
    await refreshStatisticSnapshot();
    res.json(await hydrateOrder(await prisma.order.findUnique({ where: { id: order.id } })));
  }
);

/** Cancelled by mistake: put it back on the work lists. A refund stays as recorded. */
router.post("/:orderId/restore", requireCapability("orders.delete"), param("orderId").notEmpty(), async (req, res) => {
  const order = await prisma.order.findUnique({ where: { orderId: req.params.orderId } });
  if (!order) return res.status(404).json({ message: "Order not found" });
  const up = await prisma.$transaction(async (tx) => {
    const saved = await tx.order.update({ where: { id: order.id }, data: { cancelledAt: null, cancelReason: "", lastUpdatedBy: req.user.id } });
    await logProduction(req.user.id, saved, "restored", saved.productionStatus, saved.productionStatus, "", tx);
    return saved;
  });
  await refreshStatisticSnapshot();
  res.json(await hydrateOrder(up));
});

router.post(
  "/",
  requireCapability("orders.write"),
  body("requiredCompletionDate").isISO8601(),
  body("items").isArray({ min: 1 }),
  body("productionStatus").optional().isIn(ProductionStatus),
  body("priority").optional().isIn(OrderPriority),
  body("groupCode").optional().isString(),
  body("groupId").optional({ nullable: true, checkFalsy: true }).custom(isRecordId),
  body("useGroupDueDate").optional().isBoolean(),
  body("useGroupPriority").optional().isBoolean(),
  body("totalAgreedPrice").optional().isFloat({ min: 0 }),
  body("depositPaid").optional().isFloat({ min: 0 }),
  body("depositMethod").optional().isIn(PAYMENT_METHODS),
  body("customerId").optional({ checkFalsy: true }).custom(isRecordId),
  body("customerName").optional().trim().notEmpty(),
  body("customerPhone").optional().trim().notEmpty(),
  body("mensGarmentSet").optional().isIn(["shirt", "trouser", "both"]),
  body("partLabelMode").optional().isIn(PartLabelMode),
  body("notes").optional().isString(),
  body("forStock").optional().isBoolean(),
  body("fittingDate").optional({ nullable: true, checkFalsy: true }).isISO8601(),
  body("batchName").optional().isString().isLength({ max: 60 }),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    // A retry of a save that already worked (weak connection) gets the same order back.
    const requestId = String(req.body.clientRequestId || "").slice(0, 64) || null;
    const replay = async () => {
      const made = requestId && (await prisma.order.findUnique({ where: { clientRequestId: requestId } }));
      if (made) res.status(200).json({ ...(await hydrateOrder(made)), replayed: true });
      return Boolean(made);
    };
    if (await replay()) return;

    // Ready-made stock: no customer, no deposit, one garment (and label) per piece.
    const forStock = req.body.forStock === true || req.body.forStock === "true";
    if (forStock) {
      req.body.items = expandStockItems(req.body.items);
      delete req.body.depositPaid;
      delete req.body.groupId;
      req.body.totalAgreedPrice = 0;
    }
    // Ready-made batches get their own name (typed, or built from the pieces) and an RMD number.
    const batchName = forStock ? String(req.body.batchName || "").trim() || batchTitle(req.body.items) : "";
    const idPrefix = forStock ? "RMD" : "ORD";

    if ((req.body.productionStatus || "pending") !== "pending" && !hasCapability(req.user.role, "orders.delete")) {
      return res.status(403).json({ message: "Only the owner or an admin can set the status by hand." });
    }

    const itemCheck = validateItems(req.body.items);
    if (!itemCheck.ok) return res.status(400).json({ message: itemCheck.message });
    const setCheck = validateMensGarmentSet(req.body.mensGarmentSet, req.body.items);
    if (!setCheck.ok) return res.status(400).json({ message: setCheck.message });

    try {
      const build = async (tx) => {
        const customerId = forStock ? await stockCustomerId(tx) : await resolveCustomerId(req.body, tx);
        const group = await resolveGroup(req.body, tx);
        const itemPayloads = req.body.items.map(normalizeItemPayload);
        // A different name on a known number: that person is who the garments are for.
        const typed = String(req.body.customerName || "").trim();
        if (!forStock && typed && !req.body.customerId) {
          const owner = await tx.customer.findUnique({ where: { id: customerId }, select: { name: true } });
          if (owner && owner.name.trim().toLowerCase() !== typed.toLowerCase()) {
            for (const it of itemPayloads) it.wearerName ||= typed.slice(0, 60);
          }
        }
        let orderId = await generateOrderId(tx, idPrefix);
        const createdAt = new Date();
        const estimatedProductionCompletion = computeEstimatedCompletion(createdAt, itemPayloads);
        const totalRevenue = itemPayloads.reduce((sum, i) => sum + i.lineTotal, 0);
        let totalAgreedPrice =
          req.body.totalAgreedPrice !== undefined
            ? Number(req.body.totalAgreedPrice)
            : totalRevenue;

        // Estimator: keep what was quoted, hold non-owners to the lowest price, apply the discount.
        const seesMoney = hasCapability(req.user.role, "money.view");
        const isOwner = hasCapability(req.user.role, "pricing");
        const pricing = await loadPricing(tx);
        const garments = await estimateOrder(itemPayloads, pricing, { owner: isOwner });
        for (const it of itemPayloads) {
          const info = await resolveStageSequence(it.clothingType, it.clothingCode, it.skipStages);
          it.fabricSize = cutSize(it, info.key, pricing.plan);
        }
        itemPayloads.forEach((it, i) => {
          const g = garments[i];
          it.fabricCost = g?.fabricCost ?? null;
          it.listPrice = g?.price ?? null;
          it.lowestPrice = g?.lowest ?? null;
          if (seesMoney && !isOwner && !forStock && g?.lowest && it.unitPrice < g.lowest) {
            throw Object.assign(new Error(`${it.clothingType}: the lowest price is ${g.lowest}. Only the owner can go below it.`), { status: 400 });
          }
        });
        let discount = null;
        if (seesMoney && !forStock && (req.body.applyDiscount === true || req.body.applyDiscount === "true")) {
          discount = orderDiscount({
            items: itemPayloads,
            garments,
            returning: await isReturningCustomer(customerId, tx),
            groupOrder: Boolean(group),
            deposit: req.body.depositPaid,
            priority: group && req.body.useGroupPriority && group.sharedPriority ? group.sharedPriority : req.body.priority
          });
          totalAgreedPrice = discount.payable;
        }
        const discountData = discount?.amount
          ? { discountAmount: discount.amount, discountPercent: discount.percent, discountReasons: discount.reasons, discountBy: req.user.id }
          : {};

        const due =
          group && req.body.useGroupDueDate && group.sharedDueDate
            ? group.sharedDueDate
            : new Date(req.body.requiredCompletionDate);
        checkOrderDates({ due, fitting: req.body.fittingDate });
        const priority =
          group && req.body.useGroupPriority && group.sharedPriority
            ? group.sharedPriority
            : req.body.priority || "NORMAL";
        const groupCode = group ? group.name : req.body.groupCode || "";

        const doc = await tx.order.create({
          data: {
            tenantId: DEFAULT_TENANT_ID,
            orderId,
            clientRequestId: requestId,
            customerId,
            groupId: group?.id || null,
            groupCode,
            requiredCompletionDate: due,
            fittingDate: req.body.fittingDate ? new Date(req.body.fittingDate) : null,
            estimatedProductionCompletion,
            productionStatus: req.body.productionStatus || "pending",
            priority,
            totalAgreedPrice,
            depositPaid: 0, // set from the deposit payment below
            totalRevenue,
            ...discountData,
            notes: req.body.notes ? String(req.body.notes) : "",
            partLabelMode: req.body.partLabelMode || "none",
            forStock,
            batchName,
            barcodeValue: generateOrderBarcodeValue(orderId),
            barcodeGeneratedAt: createdAt,
            createdBy: req.user.id,
            lastUpdatedBy: req.user.id
          }
        });

        await createItemsForOrder(doc, itemPayloads, tx, {
          partLabelMode: req.body.partLabelMode || "none"
        });
        if (Number(req.body.depositPaid) > 0) {
          await recordPayment(
            doc,
            { amount: Number(req.body.depositPaid), method: req.body.depositMethod || "cash", note: "Deposit", userId: req.user.id, paidAt: createdAt },
            tx
          );
        }
        await logProduction(req.user.id, doc, "order_created", null, doc.productionStatus, "", tx);
        return doc;
      };
      let created;
      // Two saves at once can pick the same order number: start that one again.
      for (let attempt = 1; !created; attempt += 1) {
        try {
          created = await prisma.$transaction(build);
        } catch (e) {
          if (e.code !== "P2002" || attempt > 3) throw e;
          if (await replay()) return;
        }
      }

      await refreshStatisticSnapshot();
      await autoPlanOrder(created.id);
      const full = await prisma.order.findUnique({ where: { id: created.id } });
      res.status(201).json(await hydrateOrder(full));
    } catch (e) {
      if (e.status) return res.status(e.status).json({ message: e.message });
      throw e;
    }
  }
);

router.put(
  "/:orderId",
  requireCapability("orders.write"),
  param("orderId").notEmpty(),
  body("requiredCompletionDate").optional().isISO8601(),
  body("items").optional().isArray({ min: 1 }),
  body("productionStatus").optional().isIn(ProductionStatus),
  body("priority").optional().isIn(OrderPriority),
  body("groupCode").optional().isString(),
  body("groupId").optional({ nullable: true, checkFalsy: true }).custom(isRecordId),
  body("totalAgreedPrice").optional().isFloat({ min: 0 }),
  body("depositPaid").optional().isFloat({ min: 0 }),
  body("depositMethod").optional().isIn(PAYMENT_METHODS),
  body("customerId").optional({ checkFalsy: true }).custom(isRecordId),
  body("customerName").optional().trim().notEmpty(),
  body("customerPhone").optional().trim().notEmpty(),
  body("mensGarmentSet").optional().isIn(["shirt", "trouser", "both"]),
  body("partLabelMode").optional().isIn(PartLabelMode),
  body("notes").optional().isString(),
  body("replaceItems").optional().isBoolean(),
  body("fittingDate").optional({ nullable: true, checkFalsy: true }).isISO8601(),
  body("priceReason").optional().isString(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const order = await prisma.order.findUnique({ where: { orderId: req.params.orderId } });
    if (!order) return res.status(404).json({ message: "Order not found" });

    if (req.body.items) {
      const itemCheck = validateItems(req.body.items);
      if (!itemCheck.ok) return res.status(400).json({ message: itemCheck.message });
      const setCheck = validateMensGarmentSet(req.body.mensGarmentSet, req.body.items);
      if (!setCheck.ok) return res.status(400).json({ message: setCheck.message });
    }

    // An order moves by scans. Setting its status by hand is for the owner and admins.
    if (req.body.productionStatus && req.body.productionStatus !== order.productionStatus && !hasCapability(req.user.role, "orders.delete")) {
      return res.status(403).json({ message: "Only the owner or an admin can set the status by hand." });
    }

    try {
      const updated = await prisma.$transaction(async (tx) => {
        await lockOrder(tx, order.id);
        const data = { lastUpdatedBy: req.user.id };

        if (req.body.customerId || (req.body.customerName && req.body.customerPhone)) {
          data.customerId = await resolveCustomerId(req.body, tx);
        }
        if (req.body.groupCode !== undefined) data.groupCode = req.body.groupCode;
        if (req.body.groupId !== undefined) {
          if (req.body.groupId) {
            const group = await resolveGroup(req.body, tx);
            data.groupId = group.id;
            data.groupCode = group.name;
          } else {
            data.groupId = null;
            if (req.body.groupCode === undefined) data.groupCode = "";
          }
        }
        if (req.body.requiredCompletionDate) {
          data.requiredCompletionDate = new Date(req.body.requiredCompletionDate);
        }
        if (req.body.priority) data.priority = req.body.priority;
        if (req.body.fittingDate !== undefined) data.fittingDate = req.body.fittingDate ? new Date(req.body.fittingDate) : null;
        // Only a date that is being changed is checked, so older orders can still be edited.
        const moved = (now, before) => (now && now.getTime() !== before?.getTime() ? now : null);
        checkOrderDates(
          { due: moved(data.requiredCompletionDate, order.requiredCompletionDate), fitting: moved(data.fittingDate, order.fittingDate) },
          order.createdAt
        );
        // Only the owner can take an order below the lowest prices it was quoted with.
        if (hasCapability(req.user.role, "money.view") && !hasCapability(req.user.role, "pricing")) {
          const kept = await tx.orderItem.findMany({ where: { order: order.id, parentItemId: null, lowestPrice: { not: null } } });
          const sent = new Map((req.body.items || []).map((i) => [String(i._id || i.id || ""), i]));
          for (const it of kept) {
            const price = sent.get(it.id)?.unitPrice;
            if (price !== undefined && Number(price) < it.lowestPrice && Number(price) < it.unitPrice) {
              throw Object.assign(new Error(`${it.clothingType}: the lowest price is ${it.lowestPrice}. Only the owner can go below it.`), { status: 400 });
            }
          }
          const floor = kept.reduce((s, it) => s + it.lowestPrice * it.quantity, 0);
          const total = req.body.totalAgreedPrice;
          if (total !== undefined && Number(total) < floor && Number(total) < order.totalAgreedPrice) {
            throw Object.assign(new Error(`The lowest total for this order is ${floor}. Only the owner can go below it.`), { status: 400 });
          }
        }
        if (req.body.totalAgreedPrice !== undefined) {
          data.totalAgreedPrice = Number(req.body.totalAgreedPrice);
        }
        // Money received is a list of payments: a changed total is recorded as a correction.
        if (req.body.depositPaid !== undefined) {
          const now = await tx.order.findUnique({ where: { id: order.id }, select: { depositPaid: true } });
          const diff = Math.round((Number(req.body.depositPaid) - (now.depositPaid || 0)) * 100) / 100;
          if (diff < 0 && !hasCapability(req.user.role, "payments.delete")) {
            throw Object.assign(new Error("Only the owner or an admin can lower what has been paid."), { status: 403 });
          }
          if (diff !== 0) {
            await recordPayment(
              order,
              { amount: diff, method: req.body.depositMethod || "other", note: "Correction from order edit", userId: req.user.id },
              tx
            );
          }
        }
        if (req.body.notes !== undefined) data.notes = String(req.body.notes);
        if (req.body.partLabelMode) data.partLabelMode = req.body.partLabelMode;
        if (req.body.productionStatus) data.productionStatus = req.body.productionStatus;

        if (req.body.items) {
          const itemPayloads = req.body.items.map(normalizeItemPayload);
          const mode = req.body.partLabelMode || order.partLabelMode || "none";
          // Garments sent without their IDs are made anew, so their prices must come with them.
          const remade = req.body.replaceItems === true || itemPayloads.every((p) => !p.id);
          if (remade && itemPayloads.some((p) => !p._priceSent) && (await tx.orderItem.count({ where: { order: order.id, unitPrice: { gt: 0 } } }))) {
            throw Object.assign(new Error("This would remove the garments' prices. Open the order again and edit it."), { status: 409 });
          }
          if (req.body.replaceItems === true) {
            await replaceItemsForOrder(order, itemPayloads, tx, { partLabelMode: mode });
          } else {
            await upsertItemsForOrder(order, itemPayloads, tx, { partLabelMode: mode });
          }
          const lines = await tx.orderItem.aggregate({ where: { order: order.id }, _sum: { lineTotal: true } });
          data.totalRevenue = lines._sum.lineTotal || 0;
          data.estimatedProductionCompletion = computeEstimatedCompletion(
            order.createdAt,
            itemPayloads
          );
        }

        const prevStatus = order.productionStatus;
        const up = await tx.order.update({ where: { id: order.id }, data });
        if (data.totalAgreedPrice !== undefined && data.totalAgreedPrice !== order.totalAgreedPrice) {
          await tx.productionLog.create({
            data: {
              orderId: order.orderId,
              mongoOrderId: order.id,
              userId: req.user.id,
              action: "price_change",
              notes: String(req.body.priceReason || "").trim().slice(0, 200),
              metadata: { from: order.totalAgreedPrice, to: data.totalAgreedPrice }
            }
          });
        }

        if (prevStatus !== up.productionStatus) {
          await logProduction(
            req.user.id,
            up,
            "status_change",
            prevStatus,
            up.productionStatus,
            "",
            tx
          );
        }
        return up;
      });

      await refreshStatisticSnapshot();
      await autoPlanOrder(updated.id);
      const full = await prisma.order.findUnique({ where: { id: updated.id } });
      res.json(await hydrateOrder(full));
    } catch (e) {
      if (e.status) return res.status(e.status).json({ message: e.message });
      throw e;
    }
  }
);

router.delete(
  "/:orderId",
  requireCapability("orders.delete"),
  param("orderId").notEmpty(),
  async (req, res) => {
    const order = await prisma.order.findUnique({ where: { orderId: req.params.orderId } });
    if (!order) return res.status(404).json({ message: "Order not found" });
    // Workers' pay logs keep every line: an order that paid someone stays.
    const paid = await prisma.payLine.count({ where: { orderDbId: order.id } });
    if (paid) {
      return res.status(409).json({
        message: "This order is in workers' pay logs and cannot be deleted."
      });
    }

    await prisma.order.delete({ where: { id: order.id } });
    await refreshStatisticSnapshot();
    res.status(204).send();
  }
);

export default router;
