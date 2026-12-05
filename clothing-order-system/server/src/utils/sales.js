import { prisma } from "../db/prisma.js";
import { DEFAULT_TENANT_ID } from "../config/tenant.js";
import { handOverItems } from "./orderPack.js";
import { isTopLevelItem } from "./productionModel.js";
import { PAYMENT_METHODS } from "./payments.js";

/**
 * Selling ready-made pieces in the showroom. A sale is one receipt
 * (SALE-0001) with one or more finished stock pieces. Each piece is handed
 * over the same way as a customer's garment (so it leaves the floor and the
 * stock list), and keeps the sale and the price it went for.
 */

async function nextSaleNo(client) {
  const last = await client.sale.findFirst({ orderBy: { createdAt: "desc" }, select: { saleNo: true } });
  const n = Number(String(last?.saleNo || "").replace(/\D/g, "")) || 0;
  return `SALE-${String(n + 1).padStart(4, "0")}`;
}

export async function sellPieces({ itemIds, method = "cash", customerName = "", customerPhone = "", note = "", userId }, client = prisma) {
  const ids = [...new Set((itemIds || []).map(String))];
  if (!ids.length) throw Object.assign(new Error("Add at least one piece"), { status: 400 });

  const items = await client.orderItem.findMany({ where: { id: { in: ids } }, include: { orderRel: true } });
  if (items.length !== ids.length) throw Object.assign(new Error("A piece was not found"), { status: 404 });
  for (const it of items) {
    if (!it.orderRel?.forStock || !isTopLevelItem(it)) {
      throw Object.assign(new Error(`${it.barcodeValue} is a customer's garment, not for sale`), { status: 400 });
    }
    if (it.saleId || it.handedOverAt) throw Object.assign(new Error(`${it.barcodeValue} is already sold`), { status: 400 });
    if (!(it.unitPrice > 0)) throw Object.assign(new Error(`${it.barcodeValue} has no price yet`), { status: 400 });
  }

  // Hand over per stock order: this also checks every piece is finished.
  const byOrder = new Map();
  for (const it of items) {
    if (!byOrder.has(it.orderRel.id)) byOrder.set(it.orderRel.id, { order: it.orderRel, ids: [] });
    byOrder.get(it.orderRel.id).ids.push(it.id);
  }

  let saleNo = await nextSaleNo(client);
  const total = Math.round(items.reduce((s, it) => s + it.unitPrice, 0) * 100) / 100;
  let sale;
  try {
    sale = await client.sale.create({
      data: {
        tenantId: DEFAULT_TENANT_ID,
        saleNo,
        saleTotal: total,
        method: PAYMENT_METHODS.includes(method) ? method : "other",
        customerName: String(customerName || "").trim().slice(0, 120),
        customerPhone: String(customerPhone || "").trim().slice(0, 40),
        note: String(note || "").slice(0, 200),
        soldBy: userId || null
      }
    });
  } catch (e) {
    if (e.code !== "P2002") throw e;
    saleNo = `SALE-${Date.now().toString().slice(-8)}`;
    sale = await client.sale.create({
      data: { tenantId: DEFAULT_TENANT_ID, saleNo, saleTotal: total, method, customerName, customerPhone, note, soldBy: userId || null }
    });
  }

  for (const { order, ids: orderItemIds } of byOrder.values()) {
    await handOverItems(order, { itemIds: orderItemIds, userId, notes: `Sold · ${sale.saleNo}` }, client);
  }
  for (const it of items) {
    await client.orderItem.update({ where: { id: it.id }, data: { saleId: sale.id, soldPrice: it.unitPrice } });
  }
  return { sale, items };
}

export function serializeSale(sale, pieces = [], names = new Map()) {
  return {
    _id: sale.id,
    saleNo: sale.saleNo,
    saleTotal: sale.saleTotal,
    method: sale.method,
    customerName: sale.customerName,
    customerPhone: sale.customerPhone,
    note: sale.note,
    soldAt: sale.soldAt,
    soldBy: sale.soldBy ? names.get(sale.soldBy) || null : null,
    pieces: pieces.map((p) => ({
      _id: p.id,
      barcodeValue: p.barcodeValue,
      clothingType: p.clothingType,
      color: p.color,
      soldPrice: p.soldPrice
    }))
  };
}
