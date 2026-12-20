import { prisma } from "../db/prisma.js";
import { DEFAULT_TENANT_ID } from "../config/tenant.js";

/**
 * Ready-made stock: garments made in the workshop with no customer. A stock
 * order belongs to one built-in "Ready-made stock" record, goes through the
 * normal production steps, and every piece is its own garment (own label,
 * own sale price in unitPrice). Stock itself is kept in the shop's
 * own system; this one only makes the pieces.
 */

export const STOCK_CUSTOMER_NAME = "Ready-made stock";
const STOCK_PHONE = "STOCK";
const MAX_PIECES = 50;

export async function stockCustomerId(client = prisma) {
  const found = await client.customer.findFirst({ where: { tenantId: DEFAULT_TENANT_ID, isStock: true } });
  if (found) return found.id;
  const made = await client.customer.create({
    data: { tenantId: DEFAULT_TENANT_ID, name: STOCK_CUSTOMER_NAME, phone: STOCK_PHONE, isStock: true }
  });
  return made.id;
}

/** "3 × white shirt" becomes three shirts, each with its own label. */
export function expandStockItems(items) {
  const out = [];
  for (const it of items) {
    const n = Math.min(MAX_PIECES, Math.max(1, Number(it.quantity) || 1));
    // Measurements stay: they are the piece's own sizes.
    for (let i = 0; i < n; i++) out.push({ ...it, quantity: 1 });
  }
  return out;
}

const AUDIENCE = { men: "Men", women: "Women", kids_boy: "Boy", kids_girl: "Girl" };
const clean = (v) => (v && v !== "unspecified" ? String(v).trim() : "");

/**
 * A ready-made batch's name built from its pieces, so batches can be told
 * apart: "3 × Shirt · Men · White", "2 × Dress · Plain, 1 × Netela · Women".
 */
export function batchTitle(items = []) {
  const pieces = items.filter((it) => (it.itemKind || "garment") !== "part");
  if (!pieces.length) return STOCK_CUSTOMER_NAME;
  const counts = new Map();
  for (const it of pieces) {
    const type = clean(it.clothingType) || "Piece";
    counts.set(type, (counts.get(type) || 0) + (Number(it.quantity) || 1));
  }
  const kinds = [...counts].map(([t, n]) => `${n} × ${t}`).join(", ");
  const same = (f) => {
    const vals = [...new Set(pieces.map((it) => clean(f(it))))];
    return vals.length === 1 ? vals[0] : "";
  };
  return [kinds, AUDIENCE[same((it) => it.audience)] || "", same((it) => it.color)]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 80);
}

/** Name to show for an order: a ready-made batch's name, else the customer's. */
export function orderDisplayName(order, customer = order?.customer, wearerName) {
  if (order?.forStock) return order.batchName || STOCK_CUSTOMER_NAME;
  const name = customer?.name || "";
  // One garment's wearer; for a whole order, only if every garment is that person's.
  let wearer = wearerName;
  if (wearer === undefined) {
    const names = new Set((order?.items || []).filter((i) => !i.parentItemId).map((i) => i.wearerName || ""));
    wearer = names.size === 1 ? [...names][0] : "";
  }
  return wearer && name ? `${wearer} (${name})` : name;
}
