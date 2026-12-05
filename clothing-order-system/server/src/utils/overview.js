import { prisma } from "../db/prisma.js";
import { buildProductionQueue } from "./productionBoard.js";
import { isTopLevelItem } from "./productionModel.js";
import { listStock } from "./stock.js";

/**
 * The owner's one-screen summary. Every count is per ORDER (garments are
 * detail inside it), with one meaning of late / due / ready everywhere:
 *  - ready: every garment finished, not yet delivered
 *  - late:  not ready, and the due date was before today
 *  - due:   not ready, due today or in the next 6 days
 */

const READY = new Set(["completed", "ready_to_pack", "ready_for_pickup"]);
const DAY = 24 * 60 * 60 * 1000;
const DUE_SOON_DAYS = 7;

function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function addDays(d, n) {
  return new Date(d.getTime() + n * DAY);
}

function sum(rows, f) {
  return Math.round(rows.reduce((s, r) => s + (f(r) || 0), 0) * 100) / 100;
}

/** Monday 00:00 of the week `d` is in. */
function weekStart(d) {
  const x = startOfDay(d);
  const dow = (x.getDay() + 6) % 7;
  return addDays(x, -dow);
}

export async function buildOverview(now = new Date()) {
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  const thisWeek = weekStart(now);
  const weeksBack = 8;
  const firstWeek = addDays(thisWeek, -7 * (weeksBack - 1));
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

  const windowStart = firstWeek < monthStart ? firstWeek : monthStart;
  const [orders, orderPayments, board, stockPieces, sales] = await Promise.all([
    prisma.order.findMany({
      select: {
        id: true,
        orderId: true,
        createdAt: true,
        requiredCompletionDate: true,
        productionStatus: true,
        priority: true,
        totalAgreedPrice: true,
        depositPaid: true,
        forStock: true,
        customer: { select: { id: true, name: true, phone: true, trusted: true } },
        items: { select: { id: true, itemKind: true, parentItemId: true, handedOverAt: true } }
      }
    }),
    prisma.payment.findMany({
      where: { paidAt: { gte: windowStart } },
      select: { amount: true, paidAt: true }
    }),
    buildProductionQueue({ includeRecommendations: false }),
    listStock(),
    prisma.sale.findMany({ where: { soldAt: { gte: windowStart } }, select: { saleTotal: true, soldAt: true } })
  ]);
  // Money in = order payments + showroom sales of ready-made pieces.
  const shopSales = sales.map((s) => ({ amount: s.saleTotal, paidAt: s.soldAt }));
  const payments = [...orderPayments, ...shopSales];

  // Board rows grouped by order: where each garment is right now.
  const rowsByOrder = new Map();
  for (const r of board.items) {
    if (!rowsByOrder.has(r.orderId)) rowsByOrder.set(r.orderId, []);
    rowsByOrder.get(r.orderId).push(r);
  }

  const open = [];
  for (const o of orders) {
    // Ready-made stock has no customer waiting: it shows as stock, not as orders.
    if (o.productionStatus === "delivered" || o.forStock) continue;
    const top = o.items.filter(isTopLevelItem);
    const given = top.filter((i) => i.handedOverAt).length;
    const rows = (rowsByOrder.get(o.orderId) || []).filter((r) => isTopLevelItem(r));
    const done = given + rows.filter((r) => r.place === "done").length;
    const ready = READY.has(o.productionStatus) || (top.length > 0 && done >= top.length);
    const started = given > 0 || (rowsByOrder.get(o.orderId) || []).some((r) => r.place !== "new");
    const due = o.requiredCompletionDate ? new Date(o.requiredCompletionDate) : null;
    const daysLeft = due ? Math.floor((startOfDay(due) - today) / DAY) : null;
    let state = "in_production";
    if (ready) state = "ready";
    else if (due && due < today) state = "late";
    else if (due && due < addDays(today, DUE_SOON_DAYS)) state = "due";
    else if (!started) state = "not_started";
    open.push({
      orderId: o.orderId,
      state,
      started,
      priority: o.priority,
      dueDate: due,
      daysLeft,
      customer: o.customer ? { _id: o.customer.id, name: o.customer.name, phone: o.customer.phone, trusted: o.customer.trusted } : null,
      garments: top.length,
      done: ready ? top.length : done,
      given,
      balance: Math.max(0, (o.totalAgreedPrice || 0) - (o.depositPaid || 0)),
      // The stage most of its unfinished garments are at, for a one-line "where".
      at: mostCommon(rows.filter((r) => r.place !== "done").map((r) => (r.inProgress ? r.openStage : r.nextStage)))
    });
  }

  const count = (state) => open.filter((o) => o.state === state).length;

  // ---- Money -------------------------------------------------------------
  const owedOrders = orders
    .map((o) => ({ o, balance: Math.max(0, (o.totalAgreedPrice || 0) - (o.depositPaid || 0)) }))
    .filter((x) => x.balance > 0);
  const owedDelivered = owedOrders.filter(
    (x) => x.o.productionStatus === "delivered" || x.o.items.some((i) => i.handedOverAt)
  );
  const oldest = owedOrders.sort((a, b) => a.o.createdAt - b.o.createdAt)[0] || null;
  const inRange = (p, from, to) => p.paidAt >= from && p.paidAt < to;
  const weeks = [];
  for (let i = 0; i < weeksBack; i++) {
    const from = addDays(firstWeek, 7 * i);
    const to = addDays(from, 7);
    weeks.push({
      weekStart: from,
      received: sum(payments.filter((p) => inRange(p, from, to)), (p) => p.amount),
      orderValue: sum(
        orders.filter((o) => o.createdAt >= from && o.createdAt < to),
        (o) => o.totalAgreedPrice
      )
    });
  }
  const newThisWeek = orders.filter((o) => !o.forStock && o.createdAt >= thisWeek);

  const money = {
    receivedToday: sum(payments.filter((p) => inRange(p, today, tomorrow)), (p) => p.amount),
    receivedThisWeek: weeks.at(-1).received,
    receivedLastWeek: weeks.at(-2).received,
    receivedThisMonth: sum(payments.filter((p) => p.paidAt >= monthStart), (p) => p.amount),
    owed: sum(owedOrders, (x) => x.balance),
    owedOrders: owedOrders.length,
    owedAfterHandover: sum(owedDelivered, (x) => x.balance),
    oldestOwed: oldest
      ? {
          orderId: oldest.o.orderId,
          customerName: oldest.o.customer?.name || "—",
          balance: oldest.balance,
          days: Math.floor((today - startOfDay(oldest.o.createdAt)) / DAY)
        }
      : null,
    shopSalesThisWeek: sum(shopSales.filter((p) => p.paidAt >= thisWeek), (p) => p.amount),
    newOrdersThisWeek: newThisWeek.length,
    newOrderValueThisWeek: sum(newThisWeek, (o) => o.totalAgreedPrice),
    weeks
  };

  // ---- Needs attention: late first, then ready to hand over, then due soon.
  const rank = { late: 0, ready: 1, due: 2 };
  const attention = open
    .filter((o) => o.state in rank)
    .sort(
      (a, b) =>
        rank[a.state] - rank[b.state] ||
        (a.daysLeft ?? 999) - (b.daysLeft ?? 999) ||
        String(a.orderId).localeCompare(String(b.orderId))
    );

  // ---- Workshop ----------------------------------------------------------
  const onStage = board.items.filter((r) => !["waiting_parts", "ready_for_assembly"].includes(r.boardStatus) && r.place !== "done");
  const stageCounts = new Map();
  for (const r of onStage) {
    const st = r.inProgress ? r.openStage : r.nextStage;
    // Off-site has its own two numbers (to send / away); showroom onwards is finished.
    if (!st || ["OFF_SITE", "SHOWROOM", "PACKAGING", "DELIVERED"].includes(st)) continue;
    const e = stageCounts.get(st) || { stage: st, count: 0, late: 0 };
    e.count += 1;
    if (r.overdue) e.late += 1;
    stageCounts.set(st, e);
  }
  const workers = new Map();
  const bump = (id, name, key, late) => {
    if (!id) return;
    const w = workers.get(id) || { _id: id, name, working: 0, next: 0, late: 0 };
    w[key] += 1;
    if (late) w.late += 1;
    workers.set(id, w);
  };
  for (const r of board.items) {
    if (r.holder) bump(r.holder._id, r.holder.name, "working", r.overdue);
    else if (r.assignment?.staff && r.boardStatus !== "off_site") bump(r.assignment.staff._id, r.assignment.staff.name, "next", r.overdue);
  }
  for (const st of board.staff.workers || []) {
    if (!workers.has(st._id) && st.active !== false) {
      workers.set(st._id, { _id: st._id, name: st.name, working: 0, next: 0, late: 0 });
    }
  }

  return {
    generatedAt: now,
    orders: {
      open: open.length,
      late: count("late"),
      due: count("due"),
      ready: count("ready"),
      // These two split every unfinished order (late and due ones are in one of them too).
      inProduction: open.filter((o) => o.started && o.state !== "ready").length,
      notStarted: open.filter((o) => !o.started && o.state !== "ready").length,
      newToday: orders.filter((o) => !o.forStock && o.createdAt >= today).length
    },
    money,
    stock: {
      inProduction: stockPieces.filter((p) => p.status === "in_production").length,
      inStock: stockPieces.filter((p) => p.status === "in_stock").length
    },
    attention,
    workshop: {
      stages: [...stageCounts.values()],
      toSend: board.items.filter((r) => r.boardStatus === "to_send").length,
      away: board.items.filter((r) => r.boardStatus === "off_site").length,
      needsWorker: board.items.filter((r) => r.boardStatus === "waiting").length,
      workers: [...workers.values()].sort((a, b) => b.working + b.next - (a.working + a.next) || a.name.localeCompare(b.name))
    }
  };
}

function mostCommon(list) {
  const m = new Map();
  for (const x of list) if (x) m.set(x, (m.get(x) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}
