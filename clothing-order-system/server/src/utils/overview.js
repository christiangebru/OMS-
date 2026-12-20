import { prisma } from "../db/prisma.js";
import { orderDisplayName } from "./stock.js";
import { buildProductionQueue } from "./productionBoard.js";
import { isTopLevelItem } from "./productionModel.js";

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
  const [orders, payments, board] = await Promise.all([
    prisma.order.findMany({
      where: { cancelledAt: null },
      select: {
        id: true,
        orderId: true,
        createdAt: true,
        requiredCompletionDate: true,
        fittingDate: true,
        productionStatus: true,
        priority: true,
        totalAgreedPrice: true,
        depositPaid: true,
        forStock: true,
        batchName: true,
        customer: { select: { id: true, name: true, phone: true, trusted: true } },
        items: { select: { id: true, itemKind: true, parentItemId: true, handedOverAt: true, wearerName: true, clothingType: true, waitingFor: true } }
      }
    }),
    prisma.payment.findMany({
      where: { paidAt: { gte: windowStart } },
      select: { amount: true, paidAt: true }
    }),
    buildProductionQueue({ includeRecommendations: false })
  ]);

  // Board rows grouped by order: where each garment is right now.
  const rowsByOrder = new Map();
  for (const r of board.items) {
    if (!rowsByOrder.has(r.orderId)) rowsByOrder.set(r.orderId, []);
    rowsByOrder.get(r.orderId).push(r);
  }

  const open = [];
  for (const o of orders) {
    // Ready-made pieces have no customer waiting: they are not counted as open orders.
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
      customer: o.customer ? { _id: o.customer.id, name: orderDisplayName(o), phone: o.forStock ? "" : o.customer.phone, trusted: o.customer.trusted } : null,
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
  // Not at a station and not with a worker (a garment's parts count once).
  const withManager = new Set(
    onStage.filter((r) => ["new", "storage", "ready"].includes(r.place)).map((r) => r.parentItemId || r.itemId)
  ).size;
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

  // ---- Makers: what is late coming back, or still out with the order nearly due.
  const stockOrders = new Set(orders.filter((o) => o.forStock).map((o) => o.orderId));
  const watch = new Map();
  for (const r of board.items) {
    if (r.boardStatus !== "off_site") continue;
    const overdue = Boolean(r.offSiteTrip?.overdue);
    const orderDue = r.requiredCompletionDate ? new Date(r.requiredCompletionDate) : null;
    const dueSoon = !stockOrders.has(r.orderId) && orderDue && orderDue < addDays(today, DUE_SOON_DAYS);
    if (!overdue && !dueSoon) continue;
    // A garment's parts out with the same person are one line.
    const key = `${r.parentItemId || r.itemId}|${r.offSiteTrip?.handlerName || ""}`;
    if (watch.has(key) && !overdue) continue;
    watch.set(key, {
      key,
      orderId: r.orderId,
      customerName: r.customer?.name || "",
      clothingType: r.clothingType,
      handlerName: r.offSiteTrip?.handlerName || "",
      handlerPhone: r.offSiteTrip?.handlerPhone || "",
      expectedReturnAt: r.offSiteTrip?.expectedReturnAt || null,
      orderDue,
      overdue
    });
  }
  // Late from the maker first, then the soonest order.
  const makers = [...watch.values()].sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.orderDue ?? 0) - (b.orderDue ?? 0));

  // ---- Fittings in the next week, and garments someone noted as waiting.
  const openOrders = orders.filter((o) => o.productionStatus !== "delivered" && !o.forStock);
  const fittings = openOrders
    .filter((o) => o.fittingDate && o.fittingDate >= today && o.fittingDate < addDays(today, DUE_SOON_DAYS))
    .sort((a, b) => a.fittingDate - b.fittingDate)
    .map((o) => ({ orderId: o.orderId, customerName: orderDisplayName(o), phone: o.customer?.phone || "", date: o.fittingDate }));
  const waiting = openOrders.flatMap((o) =>
    o.items
      .filter((i) => i.waitingFor && !i.handedOverAt && isTopLevelItem(i))
      .map((i) => ({ itemId: i.id, orderId: o.orderId, customerName: orderDisplayName(o, o.customer, i.wearerName), clothingType: i.clothingType, waitingFor: i.waitingFor }))
  );

  // ---- Coming up: garments due each week against what the shop has been finishing.
  const unfinished = new Map(open.filter((o) => o.state !== "ready").map((o) => [o.orderId, o.garments - o.done]));
  const coming = Array.from({ length: 6 }, (_, i) => ({ weekStart: addDays(thisWeek, 7 * i), garments: 0 }));
  for (const o of open) {
    if (!unfinished.has(o.orderId) || !o.dueDate) continue;
    // Anything already late counts against this week.
    const i = Math.max(0, Math.floor((startOfDay(o.dueDate) - thisWeek) / (7 * DAY)));
    if (i < coming.length) coming[i].garments += unfinished.get(o.orderId);
  }
  const finished = await prisma.stageCheckpoint.findMany({
    where: { stage: "SHOWROOM", checkedInAt: { gte: addDays(today, -28) } },
    distinct: ["orderItemId"],
    select: { orderItemId: true }
  });
  const perWeek = Math.round(finished.length / 4);

  return {
    fittings,
    waiting,
    workload: { weeks: coming, perWeek },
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
    attention,
    workshop: {
      withManager,
      stages: [...stageCounts.values()],
      toSend: board.items.filter((r) => r.boardStatus === "to_send").length,
      away: board.items.filter((r) => r.boardStatus === "off_site").length,
      needsWorker: board.items.filter((r) => r.boardStatus === "waiting").length,
      makers,
      workers: [...workers.values()].sort((a, b) => b.working + b.next - (a.working + a.next) || a.name.localeCompare(b.name))
    }
  };
}

function mostCommon(list) {
  const m = new Map();
  for (const x of list) if (x) m.set(x, (m.get(x) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}
