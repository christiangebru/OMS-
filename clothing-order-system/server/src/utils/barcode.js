import { v4 as uuidv4 } from "uuid";
import bwipjs from "bwip-js";

/**
 * Order number prefixes. Customer orders are ORD-1001; ready-made batches for
 * the shop are RMD-1002. Both share one counter, so a number is never used
 * twice and "1002-1" alone still finds the right garment.
 */
export const ORDER_PREFIXES = ["ORD", "RMD"];
const PREFIX = "(?:ORD|RMD)";

/** "RMD" for a ready-made batch number, otherwise "ORD". */
export function orderPrefix(orderId) {
  return /^RMD-/i.test(String(orderId || "").trim()) ? "RMD" : "ORD";
}

/** Both spellings an order number can have (only one exists). */
export function orderIdsForNumber(n) {
  return ORDER_PREFIXES.map((p) => `${p}-${n}`);
}

export function generateOrderBarcodeValue(orderId) {
  const id = String(orderId);
  return `${orderPrefix(id)}-${id.replace(/^(ORD|RMD)-/i, "")}`.toUpperCase();
}

export function isSimpleItemBarcode(value) {
  return new RegExp(`^${PREFIX}-\\d+-\\d+$`, "i").test(String(value || "").trim());
}

export function isPartBarcode(value) {
  return new RegExp(`^${PREFIX}-\\d+-\\d+-[A-Z]{2,4}$`, "i").test(String(value || "").trim());
}

/**
 * What people actually type or what a scanner sends: "1001", "1001-1",
 * "ord1001-1", " ORD-1001 " → "ORD-1001", "ORD-1001-1". Other values
 * (legacy ITM-… codes) are only trimmed and upper-cased.
 */
export function normalizeBarcodeInput(raw) {
  const v = String(raw || "").trim().toUpperCase().replace(/\s+/g, "");
  if (/^\d+(-\d+)?(-[A-Z]{2,4})?$/.test(v)) return `ORD-${v}`;
  return v.replace(/^(ORD|RMD)_?(?=\d)/, "$1-");
}

/**
 * Short forms an older (non-sequential) order id is shown or printed as:
 * the app shows the last 4 characters (ORD-6AC0), labels use the last 4
 * digits (ORD-6160-1). Both must scan back to the order.
 */
export function legacyOrderTails(orderId) {
  const id = String(orderId || "");
  const compact = id.replace(/^ORD-/i, "").replace(/-/g, "").toUpperCase();
  const digits = id.replace(/\D/g, "").slice(-4);
  return [compact.slice(-4), digits ? String(Number(digits)) : null].filter(Boolean);
}

export function parseOperationalBarcode(value) {
  const raw = String(value || "").trim().toUpperCase();
  const part = raw.match(/^(?:ORD|RMD)-(\d+)-(\d+)-([A-Z]{2,4})$/);
  if (part) {
    return { kind: "part", orderNumber: part[1], itemIndex: Number(part[2]), partCode: part[3] };
  }
  const item = raw.match(/^(?:ORD|RMD)-(\d+)-(\d+)$/);
  if (item) {
    return { kind: "item", orderNumber: item[1], itemIndex: Number(item[2]) };
  }
  const order = raw.match(/^(?:ORD|RMD)-(\d+)$/);
  if (order) {
    return { kind: "order", orderNumber: order[1] };
  }
  return null;
}

export function sequentialOrderNumber(orderId) {
  const m = String(orderId || "").trim().match(/^(?:ORD|RMD)-(\d+)$/i);
  return m ? Number(m[1]) : null;
}

/**
 * Human-facing garment code for labels and verbal handoff.
 * Never uses UUIDs, CUIDs, or ITM-* as the printed identity.
 * Stored barcodeValue remains the lookup key for legacy rows.
 */
export function operationalItemBarcode(orderId, index = 1, storedBarcode) {
  const n = Math.max(1, Number(index) || 1);
  if (isSimpleItemBarcode(storedBarcode)) return String(storedBarcode).trim().toUpperCase();
  const seq = sequentialOrderNumber(orderId);
  if (seq) return `${orderPrefix(orderId)}-${seq}-${n}`;
  const digits = String(orderId || "").replace(/\D/g, "").slice(-4);
  if (digits) return `ORD-${Number(digits)}-${n}`;
  const tail = String(orderId || "")
    .replace(/^ORD-/i, "")
    .replace(/-/g, "")
    .slice(-4)
    .toUpperCase();
  return `ORD-${tail || "X"}-${n}`;
}

/**
 * Short, stable garment barcode for NEW items: ORD-1001-1
 */
export function generateItemBarcodeValue(orderIdOrItemId, index = 1) {
  return operationalItemBarcode(orderIdOrItemId, index);
}

export function operationalPartBarcode(orderId, index = 1, partCode, storedBarcode) {
  const code = String(partCode || "").trim().toUpperCase();
  if (isPartBarcode(storedBarcode)) return String(storedBarcode).trim().toUpperCase();
  const parent = operationalItemBarcode(orderId, index);
  return code ? `${parent}-${code}` : parent;
}

export async function ensureUniquePartBarcode(client, orderId, index, partCode) {
  const base = operationalPartBarcode(orderId, index, partCode);
  const clash = await client.orderItem.findFirst({
    where: { barcodeValue: { equals: base, mode: "insensitive" } }
  });
  if (!clash) return base;
  for (let i = 2; i < 40; i += 1) {
    const value = `${base}${i}`;
    const again = await client.orderItem.findFirst({
      where: { barcodeValue: { equals: value, mode: "insensitive" } }
    });
    if (!again) return value;
  }
  return `${base}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

export function generateUniqueBarcode(prefix = "BC") {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${uuidv4().slice(0, 8).toUpperCase()}`;
}

export async function ensureUniqueItemBarcode(client, orderId, index, _itemId) {
  let n = Math.max(1, Number(index) || 1);
  for (let i = 0; i < 40; i += 1) {
    const value = operationalItemBarcode(orderId, n);
    const clash = await client.orderItem.findFirst({
      where: { barcodeValue: { equals: value, mode: "insensitive" } }
    });
    if (!clash) return value;
    n += 1;
  }
  return operationalItemBarcode(orderId, n);
}

const BARCODE_DEFAULTS = {
  bcid: "code128",
  scale: 6,
  height: 14,
  includetext: false,
  textxalign: "center",
  paddingwidth: 12,
  paddingheight: 8,
  backgroundcolor: "FFFFFF",
  barcolor: "000000"
};

function barcodeOptions(text, opts = {}) {
  return {
    ...BARCODE_DEFAULTS,
    text: String(text),
    scale: opts.scale || BARCODE_DEFAULTS.scale,
    height: opts.height || BARCODE_DEFAULTS.height,
    includetext: opts.includetext === true,
    textsize: opts.textsize || 10,
    paddingwidth: opts.paddingwidth ?? BARCODE_DEFAULTS.paddingwidth,
    paddingheight: opts.paddingheight ?? BARCODE_DEFAULTS.paddingheight
  };
}

/**
 * High-resolution Code128 PNG. Bars only — human-readable code is rendered
 * as text beside the image so it stays sharp when printed or scaled.
 */
export async function renderBarcodePng(text, opts = {}) {
  return bwipjs.toBuffer(barcodeOptions(text, opts));
}

/**
 * Vector Code128 for on-screen / print labels (no CSS upscaling blur).
 */
export function renderBarcodeSvg(text, opts = {}) {
  const toSvg = typeof bwipjs.toSVG === "function" ? bwipjs.toSVG : null;
  if (!toSvg) {
    throw new Error("SVG barcode rendering is not available");
  }
  return toSvg(
    barcodeOptions(text, {
      ...opts,
      scale: opts.scale || 3,
      includetext: false
    })
  );
}
