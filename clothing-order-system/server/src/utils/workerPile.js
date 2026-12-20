import { prisma } from "../db/prisma.js";

/** Checkpoints that are not work at a station (no worker pile). */
export const NOT_PILE_STAGES = ["RECEIVED", "OFF_SITE"];

const PRIORITY_RANK = { VIP: 0, RUSH: 1 };

/** Late first, then VIP/RUSH, then the nearest due date, then who was given it first. */
export function pileOrder(a, b) {
  const now = Date.now();
  const due = (x) => new Date(x.order?.requiredCompletionDate || 8640000000000000).getTime();
  const late = (x) => (due(x) < now ? 0 : 1);
  const pr = (x) => PRIORITY_RANK[x.order?.priority] ?? 2;
  return (
    late(a) - late(b) ||
    pr(a) - pr(b) ||
    due(a) - due(b) ||
    new Date(a.checkedInAt).getTime() - new Date(b.checkedInAt).getTime()
  );
}

/**
 * Everything a worker holds at a station: the one being worked on (started)
 * and the pile waiting behind it, most urgent first.
 */
export async function workerPile(staffId, client = prisma) {
  if (!staffId) return { working: [], pile: [] };
  const cps = await client.stageCheckpoint.findMany({
    where: {
      checkedInByStaffId: staffId,
      checkedOutAt: null,
      stage: { notIn: NOT_PILE_STAGES },
      orderItem: { orderRel: { cancelledAt: null } }
    },
    include: { orderItem: { include: { orderRel: true } } }
  });
  const rows = cps.map((c) => ({ ...c, order: c.orderItem?.orderRel || null }));
  return {
    working: rows.filter((c) => c.startedAt),
    pile: rows.filter((c) => !c.startedAt).sort(pileOrder)
  };
}

/** When the worker has nothing started, the most urgent garment in the pile starts. */
export async function startNextInPile(staffId, client = prisma) {
  const { working, pile } = await workerPile(staffId, client);
  if (working.length || !pile.length) return null;
  return client.stageCheckpoint.update({ where: { id: pile[0].id }, data: { startedAt: new Date() } });
}

/** Work time at a station: from when it was started (not when it joined the pile). */
export function workStart(cp) {
  return cp?.startedAt || cp?.checkedInAt;
}
