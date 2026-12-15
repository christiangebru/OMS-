/**
 * Payroll: workers' pay comes from the production scans.
 *
 * There is no separate payroll workflow. When a paid step is scanned out, the
 * worker who did it gets one line in their pay log, priced from the garment's
 * pay specs (entered when the order was taken) and the price list in force on
 * the day the order was taken. Balances are always the sum of the lines; lines
 * are never changed or deleted (a database trigger enforces it).
 *
 *   DESIGN     scanned out → design fee to the designer, charged to the embroiderer
 *   EMBROIDERY scanned out → embroidery price (type × width band × density)
 *   sewing     the last sewing step scanned out → one sewing price (type × size × pay level);
 *              sewing & cutting on its own is never paid
 *   OFF_SITE   trip back, with a registered maker → off-site price for the work the trip covered
 *   FINISHING  not per piece: finishers are on a monthly salary
 *
 * A step done again (rework) is not paid twice: it gets a 0 "redone" line for the owners.
 */
import { prisma } from "../db/prisma.js";
import { DEFAULT_TENANT_ID } from "../config/tenant.js";
import { canonicalStage, expandSkipStages } from "./productionModel.js";
import { resolveStageSequence } from "./stageSequence.js";
import { operationalItemBarcode, operationalPartBarcode } from "./barcode.js";

export const EMBROIDERY_TYPES = [
  { key: "neck_wrists", label: "Neck + wrists" },
  { key: "neck_wrists_bottom", label: "Neck + wrists + bottom edge" },
  { key: "full", label: "Full / top to bottom" },
  { key: "netela_border", label: "Netela border" },
  { key: "custom", label: "Custom / abstract design" }
];
export const EMBROIDERY_TYPE_KEYS = EMBROIDERY_TYPES.map((t) => t.key);
export const DENSITIES = ["light", "normal", "heavy"];
export const WIDTH_BANDS = [
  { key: "0-29", min: 0, max: 29 },
  { key: "30-39", min: 30, max: 39 },
  { key: "40-49", min: 40, max: 49 },
  { key: "50-59", min: 50, max: 59 },
  { key: "60-69", min: 60, max: 69 },
  { key: "70+", min: 70, max: Infinity }
];
export const PAY_LEVELS = ["A", "B", "C"];
export const SIZE_GROUPS = ["adult", "kids"];
export const PAY_TYPES = ["piece", "salary"];
export const RATE_KINDS = ["embroidery", "design", "sewing", "offsite"];
/** Lines the owner writes by hand. Payments and advances lower the balance. */
export const OWNER_LINE_TYPES = ["payment", "advance", "correction", "salary"];
export const PAY_METHODS = ["cash", "bank", "telebirr", "cbe_birr", "other"];

/** The workshop's day: Addis Ababa is UTC+3 all year. */
const SHOP_OFFSET_MS = 3 * 60 * 60 * 1000;

export function shopDate(at = new Date()) {
  return new Date(new Date(new Date(at).getTime() + SHOP_OFFSET_MS).toISOString().slice(0, 10));
}

export function widthBand(cm) {
  const n = Number(cm);
  if (!Number.isFinite(n) || n <= 0) return null;
  return WIDTH_BANDS.find((b) => n >= b.min && n <= b.max)?.key || null;
}

export function sizeGroup(item) {
  const kids = /^kids/.test(String(item?.audience || "")) || ["kids", "baby"].includes(item?.size);
  return kids ? "kids" : "adult";
}

/** Density picks the point in the range: light = bottom, normal = middle, heavy = top. */
export function priceInRange(min, max, density) {
  const lo = Number(min) || 0;
  const hi = Math.max(lo, Number(max) || 0);
  if (density === "light") return lo;
  if (density === "heavy") return hi;
  return round2((lo + hi) / 2);
}

export function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function num(v) {
  return v == null ? 0 : Number(v);
}

/** The price list in force on the day an order was taken (null if none starts by then). */
export async function priceListOn(date, client = prisma) {
  return client.priceList.findFirst({
    where: { tenantId: DEFAULT_TENANT_ID, startsOn: { lte: shopDate(date) } },
    orderBy: { startsOn: "desc" },
    include: { rates: true }
  });
}

function findRate(list, kind, match) {
  if (!list) return null;
  const rows = list.rates.filter((r) => r.kind === kind);
  const fits = (r, size) =>
    Object.entries(match).every(([k, v]) => (k === "sizeGroup" ? r.sizeGroup === size : (r[k] || "") === (v || "")));
  // A rate for the garment's size first, then one for any size.
  return rows.find((r) => fits(r, match.sizeGroup || "")) || rows.find((r) => fits(r, "")) || null;
}

/**
 * Price of one kind of work on one garment (whole garment, before splitting over
 * parts), from the order's price list. Missing data gives 0 and a reason.
 */
export function priceWork({ kind, list, garment, typeKey, payLevel = "", work = "" }) {
  const qty = Math.max(1, Number(garment.quantity) || 1);
  const size = sizeGroup(garment);
  const specs = { clothingType: typeKey, sizeGroup: size, quantity: qty };
  let rate = null;
  let missing = "";
  if (!list) missing = "No price list was in force when this order was taken";
  else if (kind === "embroidery") {
    const band = widthBand(garment.embroideryWidthCm);
    Object.assign(specs, {
      embroideryType: garment.embroideryType || "",
      widthCm: garment.embroideryWidthCm ?? null,
      lengthCm: garment.embroideryLengthCm ?? null,
      widthBand: band,
      density: garment.embroideryDensity || "normal"
    });
    if (!garment.embroideryType || !band) missing = "Embroidery type or width missing on the order";
    else {
      rate = findRate(list, "embroidery", { embroideryType: garment.embroideryType, widthBand: band });
      if (!rate) missing = `No embroidery price for ${garment.embroideryType} ${band} cm`;
    }
  } else if (kind === "design") {
    rate = findRate(list, "design", { clothingType: typeKey, sizeGroup: size });
    if (!rate) missing = `No design fee for ${typeKey} (${size})`;
  } else if (kind === "sewing") {
    specs.payLevel = payLevel;
    if (!payLevel) missing = "The worker has no pay level (A/B/C)";
    else {
      rate = findRate(list, "sewing", { clothingType: typeKey, sizeGroup: size, payLevel });
      if (!rate) missing = `No sewing price for ${typeKey} (${size}, level ${payLevel})`;
    }
  } else if (kind === "offsite") {
    specs.work = work;
    rate = findRate(list, "offsite", { clothingType: typeKey, sizeGroup: size, work });
    if (!rate) missing = `No off-site price for ${typeKey} (${size}): ${work || "?"}`;
  }
  const each = rate
    ? kind === "embroidery"
      ? priceInRange(rate.minPrice, rate.maxPrice, garment.embroideryDensity)
      : num(rate.minPrice)
    : 0;
  return { amount: round2(each * qty), missing, specs, priceListId: list?.id || null };
}

/** Parts of the garment that go through `stage` (their price share is split equally). */
function partsThrough(parts, stage) {
  return parts.filter((p) => !expandSkipStages(p.skipStages || []).includes(stage));
}

function codeOf(item, orderId) {
  return item.itemKind === "part"
    ? operationalPartBarcode(orderId, item.itemIndex || 1, item.partCode, item.barcodeValue)
    : operationalItemBarcode(orderId, item.itemIndex || 1, item.barcodeValue);
}

async function writeLine(tx, data) {
  const existing = await tx.payLine.findUnique({ where: { uniqueKey: data.uniqueKey } });
  if (existing) return existing;
  return tx.payLine.create({ data: { tenantId: DEFAULT_TENANT_ID, ...data } });
}

/** Last in-shop sewing step of a route: there the one sewing price is paid. */
export function sewingPayStage(route = []) {
  if (route.includes("FINAL_SEWING")) return "FINAL_SEWING";
  if (route.includes("SEWING_CUTTING")) return "SEWING_CUTTING";
  return null;
}

/**
 * Write the pay line(s) for a checkpoint that was just closed (scan-out, or an
 * off-site trip back). Runs inside the scan's transaction. Never throws for
 * missing prices: the line is written as 0 and flagged for the owner.
 */
export async function recordPayForCheckpoint(tx, checkpointId) {
  const cp = await tx.stageCheckpoint.findUnique({ where: { id: checkpointId } });
  if (!cp || !cp.checkedOutAt) return [];
  const stage = canonicalStage(cp.stage);
  const item = await tx.orderItem.findUnique({ where: { id: cp.orderItemId } });
  if (!item) return [];
  const garment = item.parentItemId ? await tx.orderItem.findUnique({ where: { id: item.parentItemId } }) : item;
  if (!garment) return [];
  const order = await tx.order.findUnique({ where: { id: garment.order } });
  if (!order) return [];

  const base = {
    checkpointId: cp.id,
    orderDbId: order.id,
    orderItemId: item.id,
    orderCode: order.orderId,
    itemCode: codeOf(item, order.orderId),
    stage: cp.stage
  };

  if (stage === "OFF_SITE") {
    if (!cp.offSiteMakerId) return []; // a name only: paid outside the system
    const info = await resolveStageSequence(garment.clothingType, garment.clothingCode);
    const work = (cp.coveredStages || []).map((s) => canonicalStage(s) || s).join("+");
    const list = await priceListOn(order.createdAt, tx);
    const p = priceWork({ kind: "offsite", list, garment, typeKey: info.key || "", work });
    return [
      await writeLine(tx, {
        ...base,
        offSiteMakerId: cp.offSiteMakerId,
        type: "earning",
        work: "offsite",
        amount: p.amount,
        priceListId: p.priceListId,
        specs: { ...p.specs, priceMissing: Boolean(p.missing) },
        needsReview: Boolean(p.missing),
        note: p.missing || `Off-site: ${work.replaceAll("+", ", ").toLowerCase() || "work"}`,
        uniqueKey: `earn:offsite:${cp.id}`
      })
    ];
  }

  const paidKind = stage === "DESIGN" ? "design" : stage === "EMBROIDERY" ? "embroidery" : ["SEWING_CUTTING", "FINAL_SEWING"].includes(stage) ? "sewing" : null;
  if (!paidKind) return [];
  // Steps closed for the garment because its parts did them ("Done on parts") have no worker.
  const staffId = cp.checkedInByStaffId || cp.checkedOutByStaffId;
  if (!staffId) return [];
  const staff = await tx.staff.findUnique({ where: { id: staffId } });
  if (!staff || staff.payType === "salary") return [];

  const info = await resolveStageSequence(garment.clothingType, garment.clothingCode, garment.skipStages);
  const typeKey = info.key || "";
  if (paidKind === "sewing") {
    if (item.id !== garment.id) return [];
    // Sewing & cutting alone is never paid: the one sewing price comes with the last sewing step.
    if (stage !== sewingPayStage(info.stageSequence)) return [];
  }

  // Parts: the garment's price is split over the parts that go through the step.
  let share = 1;
  if (item.id !== garment.id) {
    const parts = await tx.orderItem.findMany({ where: { parentItemId: garment.id } });
    share = 1 / Math.max(1, partsThrough(parts, stage).length || parts.length);
  }

  const earnKey = `earn:${paidKind}:${item.id}`;
  const paidBefore = await tx.payLine.findUnique({ where: { uniqueKey: earnKey } });
  if (paidBefore?.checkpointId === cp.id) return [paidBefore];
  if (paidBefore) {
    return [
      await writeLine(tx, {
        ...base,
        staffId,
        type: "redone",
        work: paidKind,
        amount: 0,
        needsReview: true,
        note: `${stage.toLowerCase().replace("_", " ")} done again — paid once`,
        uniqueKey: `redo:${cp.id}`
      })
    ];
  }

  const list = await priceListOn(order.createdAt, tx);
  const p = priceWork({ kind: paidKind, list, garment, typeKey, payLevel: staff.payLevel });
  const notes = [];
  let review = Boolean(p.missing);
  if (p.missing) notes.push(p.missing);
  if (share < 1) notes.push(`Part ${item.partCode || ""}: ${Math.round(share * 100)}% of the garment`);
  if (paidKind === "sewing") {
    const cutBy = await tx.stageCheckpoint.findFirst({
      where: {
        orderItemId: garment.id,
        stage: { in: ["SEWING_CUTTING", "CUTTING", "SEWING"] },
        checkedInByStaffId: { not: null, notIn: [staffId] }
      }
    });
    if (cutBy && stage !== "SEWING_CUTTING") {
      review = true;
      notes.push("Sewing & cutting was done by another worker");
    }
  }
  const line = await writeLine(tx, {
    ...base,
    staffId,
    type: paidKind === "design" ? "design_fee_in" : "earning",
    work: paidKind,
    amount: round2(p.amount * share),
    priceListId: p.priceListId,
    specs: { ...p.specs, share, priceMissing: Boolean(p.missing) },
    needsReview: review,
    note: notes.join(" · ") || (paidKind === "design" ? "Design fee" : `${paidKind[0].toUpperCase()}${paidKind.slice(1)}`),
    uniqueKey: earnKey
  });
  const out = [line];
  if (paidKind === "design" || paidKind === "embroidery") {
    out.push(...(await chargeDesignFee(tx, garment, order, typeKey, list)));
  }
  return out;
}

/**
 * The design fee is taken from the embroiderer of the same garment. Written as
 * soon as both a design line and an embroidery line exist (in either order),
 * once per embroidery line, in proportion to that line's share.
 */
async function chargeDesignFee(tx, garment, order, typeKey, list) {
  const parts = await tx.orderItem.findMany({ where: { parentItemId: garment.id }, select: { id: true } });
  const family = [garment.id, ...parts.map((p) => p.id)];
  const designed = await tx.payLine.count({ where: { orderItemId: { in: family }, type: "design_fee_in" } });
  if (!designed) return [];
  const embroidery = await tx.payLine.findMany({
    where: { orderItemId: { in: family }, type: "earning", work: "embroidery", staffId: { not: null } }
  });
  if (!embroidery.length) return [];
  const fee = priceWork({ kind: "design", list, garment, typeKey });
  // No fee set: the designer's line is already flagged; nothing to take from the embroiderer.
  if (!fee.amount) return [];
  const out = [];
  for (const e of embroidery) {
    const share = Number(e.specs?.share ?? 1) || 1;
    out.push(
      await writeLine(tx, {
        staffId: e.staffId,
        type: "design_fee_out",
        work: "design",
        amount: -round2(fee.amount * share),
        orderDbId: order.id,
        orderItemId: e.orderItemId,
        orderCode: e.orderCode,
        itemCode: e.itemCode,
        stage: "DESIGN",
        priceListId: fee.priceListId,
        needsReview: Boolean(fee.missing),
        note: fee.missing || "Design fee (paid to the designer)",
        uniqueKey: `designout:${e.uniqueKey}`
      })
    );
  }
  return out;
}

/**
 * Lines written as 0 because a price (or a worker's pay level) was missing, that
 * nobody has fixed yet. Fixing never edits them: it adds a "price_added" line.
 */
export async function waitingLines(tx = prisma) {
  const lines = await tx.payLine.findMany({
    where: { amount: 0, type: { in: ["earning", "design_fee_in"] }, needsReview: true, orderItemId: { not: null } },
    orderBy: { at: "asc" }
  });
  if (!lines.length) return [];
  const fixed = await tx.payLine.findMany({
    where: { uniqueKey: { in: lines.map((l) => `fix:${l.id}`) } },
    select: { uniqueKey: true }
  });
  const done = new Set(fixed.map((f) => f.uniqueKey));
  return lines.filter((l) => !done.has(`fix:${l.id}`));
}

/**
 * Price every waiting line again from the price list in force on its order's day.
 * Runs by itself whenever prices are saved or a worker's pay level is set, so the
 * owner never has to hunt for lines that were waiting.
 */
export async function repriceWaiting(tx, userId = null) {
  let fixed = 0;
  let added = 0;
  for (const l of await waitingLines(tx)) {
    const item = await tx.orderItem.findUnique({ where: { id: l.orderItemId } });
    if (!item) continue;
    const garment = item.parentItemId ? await tx.orderItem.findUnique({ where: { id: item.parentItemId } }) : item;
    const order = garment ? await tx.order.findUnique({ where: { id: garment.order } }) : null;
    if (!order) continue;
    const staff = l.staffId ? await tx.staff.findUnique({ where: { id: l.staffId } }) : null;
    const info = await resolveStageSequence(garment.clothingType, garment.clothingCode, garment.skipStages);
    const list = await priceListOn(order.createdAt, tx);
    const share = Number(l.specs?.share ?? 1) || 1;
    const p = priceWork({ kind: l.work, list, garment, typeKey: info.key || "", payLevel: staff?.payLevel || "", work: l.specs?.work || "" });
    const amount = round2(p.amount * share);
    if (!amount) continue;
    await tx.payLine.create({
      data: {
        tenantId: DEFAULT_TENANT_ID,
        staffId: l.staffId,
        offSiteMakerId: l.offSiteMakerId,
        type: "price_added",
        amount,
        work: l.work,
        checkpointId: l.checkpointId,
        orderDbId: l.orderDbId,
        orderItemId: l.orderItemId,
        orderCode: l.orderCode,
        itemCode: l.itemCode,
        stage: l.stage,
        priceListId: p.priceListId,
        specs: { ...p.specs, share, fixes: l.id },
        note: "Price added",
        uniqueKey: `fix:${l.id}`,
        recordedByUserId: userId
      }
    });
    fixed += 1;
    added += amount;
    if (l.work === "design") await chargeDesignFee(tx, garment, order, info.key || "", list);
  }
  return { fixed, added: round2(added) };
}

/** Shape of a line for the API (Decimal → number). */
export function serializeLine(l, names = new Map()) {
  return {
    _id: l.id,
    type: l.type,
    amount: num(l.amount),
    work: l.work,
    orderCode: l.orderCode,
    itemCode: l.itemCode,
    stage: l.stage,
    specs: l.specs || null,
    method: l.method,
    note: l.note,
    needsReview: l.needsReview,
    recordedBy: l.recordedByUserId ? names.get(l.recordedByUserId) || null : null,
    at: l.at
  };
}
