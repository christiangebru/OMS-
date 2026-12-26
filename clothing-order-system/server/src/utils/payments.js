import { prisma } from "../db/prisma.js";
import { lockOrder } from "./orderLock.js";

export const PAYMENT_METHODS = ["cash", "telebirr", "cbe_birr", "bank", "other"];

/** Keep order.depositPaid equal to the sum of its payments (the rest of the app reads it). */
export async function syncPaidTotal(orderDbId, client = prisma) {
  const agg = await client.payment.aggregate({ where: { orderId: orderDbId }, _sum: { amount: true } });
  const paid = Math.round((agg._sum.amount || 0) * 100) / 100;
  await client.order.update({ where: { id: orderDbId }, data: { depositPaid: paid } });
  return paid;
}

/**
 * Money written straight onto the order (older orders, seed data) without a
 * payment row: add it as one earlier payment so the history adds up. A paid
 * total that is lower than its payments is put right. Inside a transaction the
 * caller holds the order's lock.
 */
export async function ensurePaymentHistory(order, client = prisma) {
  const fresh = await client.order.findUnique({ where: { id: order.id }, select: { depositPaid: true, createdAt: true } });
  if (!fresh) return;
  const agg = await client.payment.aggregate({ where: { orderId: order.id }, _sum: { amount: true } });
  const gap = Math.round(((fresh.depositPaid || 0) - (agg._sum.amount || 0)) * 100) / 100;
  if (!gap) return;
  // Look again with the order locked: a payment may be on its way in or out.
  if (client === prisma) {
    return prisma.$transaction(async (tx) => {
      await lockOrder(tx, order.id);
      await ensurePaymentHistory(order, tx);
    });
  }
  if (gap < 0) {
    await syncPaidTotal(order.id, client);
  } else {
    await client.payment.create({
      data: { orderId: order.id, amount: gap, method: "other", paidAt: fresh.createdAt, note: "Deposit (recorded before payment history)" }
    });
  }
}

/** Record one payment and update the order's paid total. */
export async function recordPayment(order, { amount, method = "cash", paidAt, note = "", userId, clientRequestId }, client = prisma) {
  await lockOrder(client, order.id);
  await ensurePaymentHistory(order, client);
  const value = Number(amount);
  if (!Number.isFinite(value) || value === 0) {
    throw Object.assign(new Error("Enter an amount"), { status: 400 });
  }
  const payment = await client.payment.create({
    data: {
      orderId: order.id,
      amount: value,
      method: PAYMENT_METHODS.includes(method) ? method : "other",
      paidAt: paidAt ? new Date(paidAt) : new Date(),
      note: String(note || "").slice(0, 200),
      recordedBy: userId || null,
      clientRequestId: clientRequestId || null
    }
  });
  const paid = await syncPaidTotal(order.id, client);
  return { payment, paid };
}

export function serializePayment(p, names = new Map()) {
  return {
    _id: p.id,
    amount: p.amount,
    method: p.method,
    paidAt: p.paidAt,
    note: p.note,
    recordedBy: p.recordedBy ? names.get(p.recordedBy) || null : null
  };
}

export async function listPayments(orderDbId, client = prisma) {
  await ensurePaymentHistory({ id: orderDbId }, client);
  const rows = await client.payment.findMany({ where: { orderId: orderDbId }, orderBy: { paidAt: "asc" } });
  const ids = [...new Set(rows.map((r) => r.recordedBy).filter(Boolean))];
  const users = ids.length ? await client.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  return rows.map((r) => serializePayment(r, names));
}
