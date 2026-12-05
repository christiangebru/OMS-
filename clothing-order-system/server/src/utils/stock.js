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
