/*
 * Undo for workshop moves. Before a move we keep a copy of the rows it can
 * touch; undo puts them back, but only if nothing has changed them since.
 * Held in memory for a few minutes: it is for "that was the wrong one", not
 * for rewriting history.
 */
import crypto from "crypto";
import { prisma } from "../db/prisma.js";
import { lockOrder } from "./orderLock.js";
import { isRecordId } from "./recordId.js";

export const UNDO_MINUTES = 10;
const MAX = 200;
const store = new Map();

/** Order matters: rows are removed from the last table first. */
const TABLES = ["order", "orderItem", "stageCheckpoint", "staffAssignment", "payLine"];

async function snapshot({ orderDbId, workerIds }, client = prisma) {
  const items = await client.orderItem.findMany({ where: { order: orderDbId } });
  const itemIds = items.map((i) => i.id);
  const [order, stageCheckpoint, staffAssignment, payLine] = await Promise.all([
    client.order.findMany({ where: { id: orderDbId } }),
    client.stageCheckpoint.findMany({
      where: {
        OR: [
          { orderItemId: { in: itemIds } },
          // A worker finishing here can start the next garment in their pile.
          { checkedInByStaffId: { in: workerIds }, checkedOutAt: null }
        ]
      }
    }),
    client.staffAssignment.findMany({ where: { orderItemId: { in: itemIds } } }),
    client.payLine.findMany({ where: { orderDbId } })
  ]);
  // Plain values, so two copies can be compared.
  return JSON.parse(JSON.stringify({ order, orderItem: items, stageCheckpoint, staffAssignment, payLine }));
}

const stable = (snap) =>
  JSON.stringify(TABLES.map((t) => [...snap[t]].sort((a, b) => a.id.localeCompare(b.id)).map(({ updatedAt, ...row }) => row)));

/**
 * Put in front of a route that moves a garment: a successful move answers with
 * an `undo` token.
 */
export function undoable(refresh) {
  return async (req, res, next) => {
    try {
      let item = null;
      if (req.params.id && isRecordId(req.params.id)) {
        item = await prisma.orderItem.findUnique({ where: { id: req.params.id } });
      } else if (req.body?.barcodeValue) {
        item = await prisma.orderItem.findFirst({ where: { barcodeValue: String(req.body.barcodeValue).trim() } });
      }
      if (!item) return next(); // order labels (packing, delivery) are not undone here
      const items = await prisma.orderItem.findMany({ where: { order: item.order }, select: { id: true } });
      const open = await prisma.stageCheckpoint.findMany({
        where: { orderItemId: { in: items.map((i) => i.id) }, checkedOutAt: null },
        select: { checkedInByStaffId: true }
      });
      const workerIds = [...new Set([req.body?.staffId, ...open.map((c) => c.checkedInByStaffId)].filter(Boolean))];
      const scope = { orderDbId: item.order, workerIds };
      const before = await snapshot(scope);

      const send = res.json.bind(res);
      res.json = (payload) => {
        if (res.statusCode >= 300) return send(payload);
        snapshot(scope)
          .then((after) => {
            if (stable(before) === stable(after)) return send(payload);
            const token = crypto.randomBytes(12).toString("hex");
            store.set(token, { ...scope, before, after, userId: req.user.id, at: Date.now(), refresh });
            if (store.size > MAX) store.delete(store.keys().next().value);
            return send({ ...payload, undo: token });
          })
          .catch((e) => {
            console.error("[undo] could not record", e);
            send(payload);
          });
        return res;
      };
      next();
    } catch (e) {
      next(e);
    }
  };
}

export async function undo(token, user) {
  const entry = store.get(token);
  const fail = (status, message) => Object.assign(new Error(message), { status });
  if (!entry || Date.now() - entry.at > UNDO_MINUTES * 60000) throw fail(410, "It is too late to undo this.");
  if (entry.userId !== user.id && user.role !== "owner") throw fail(403, "Only the person who did it can undo it.");
  const { before, after } = entry;
  await prisma.$transaction(async (tx) => {
    await lockOrder(tx, entry.orderDbId);
    const now = await snapshot(entry, tx);
    if (stable(now) !== stable(after)) throw fail(409, "Something changed since, so it cannot be undone.");
    // Pay lines are append-only; the database lets an undo take back the ones just written.
    await tx.$executeRaw`SELECT set_config('app.undo', 'on', true)`;
    for (const table of [...TABLES].reverse()) {
      const old = new Set(before[table].map((r) => r.id));
      const made = after[table].filter((r) => !old.has(r.id)).map((r) => r.id);
      if (made.length) await tx[table].deleteMany({ where: { id: { in: made } } });
    }
    for (const table of TABLES) {
      const current = new Map(after[table].map((r) => [r.id, r]));
      for (const row of before[table]) {
        const changed = current.get(row.id);
        if (!changed) continue;
        const data = Object.fromEntries(
          Object.entries(row).filter(([k, v]) => k !== "updatedAt" && JSON.stringify(v) !== JSON.stringify(changed[k]))
        );
        if (Object.keys(data).length) await tx[table].update({ where: { id: row.id }, data });
      }
    }
    const order = before.order[0];
    await tx.productionLog.create({
      data: { orderId: order.orderId, mongoOrderId: order.id, userId: user.id, action: "undo", notes: "Last move undone" }
    });
  });
  store.delete(token);
  for (const id of entry.workerIds) await entry.refresh?.(id);
}
