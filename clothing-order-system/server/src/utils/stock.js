import { prisma } from "../db/prisma.js";
import { DEFAULT_TENANT_ID } from "../config/tenant.js";
import { isGarmentCompleteStage, isTopLevelItem } from "./productionModel.js";
import { deriveCurrentStage, resolveStageSequence } from "./stageSequence.js";
import { itemOffSiteStages } from "./offSite.js";

/**
 * Ready-made stock: garments made in the workshop with no customer. A stock
 * order belongs to one built-in "Ready-made stock" record, goes through the
 * normal production steps, and every piece is its own garment (own label,
 * own sale price in unitPrice).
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
    // Measurements stay: they are the piece's own sizes for the showroom.
    for (let i = 0; i < n; i++) out.push({ ...it, quantity: 1 });
  }
  return out;
}

const FINISHED_ORDER = new Set(["completed", "ready_to_pack", "ready_for_pickup", "delivered"]);

/**
 * in_production → in_stock (finished, same test as handing over) → sold.
 * `sequenceFor` resolves the item's route (cached by the caller).
 */
export async function stockStatus(item, order, sequenceFor) {
  if (item.handedOverAt || order.productionStatus === "delivered") return "sold";
  if (FINISHED_ORDER.has(order.productionStatus)) return "in_stock";
  const { stageSequence, offSiteStages } = await sequenceFor(item);
  const stage = deriveCurrentStage(item.checkpoints || [], stageSequence, itemOffSiteStages(item, offSiteStages));
  return isGarmentCompleteStage(stage) ? "in_stock" : "in_production";
}

export async function listStock(client = prisma) {
  const orders = await client.order.findMany({
    where: { forStock: true },
    orderBy: { createdAt: "desc" },
    include: {
      items: {
        include: {
          checkpoints: true,
          images: { select: { imageUrl: true }, take: 1, orderBy: { sortOrder: "asc" } }
        }
      }
    }
  });
  const cache = new Map();
  const sequenceFor = (item) => {
    const key = `${item.clothingType}|${item.clothingCode}|${(item.skipStages || []).join(",")}`;
    if (!cache.has(key)) cache.set(key, resolveStageSequence(item.clothingType, item.clothingCode, item.skipStages));
    return cache.get(key);
  };
  const pieces = [];
  for (const o of orders) {
    for (const it of o.items.filter(isTopLevelItem).sort((a, b) => a.itemIndex - b.itemIndex)) {
      pieces.push({
        _id: it.id,
        orderId: o.orderId,
        itemIndex: it.itemIndex,
        barcodeValue: it.barcodeValue,
        clothingType: it.clothingType,
        clothingCode: it.clothingCode,
        audience: it.audience,
        size: it.size,
        length: it.length,
        fabricType: it.fabricType,
        color: it.color,
        neckType: it.neckType,
        handType: it.handType,
        notes: it.notes,
        unitPrice: it.unitPrice,
        photo: it.images[0]?.imageUrl || null,
        status: await stockStatus(it, o, sequenceFor),
        soldAt: it.handedOverAt,
        soldPrice: it.soldPrice ?? null,
        createdAt: o.createdAt,
        targetDate: o.requiredCompletionDate
      });
    }
  }
  return pieces;
}
