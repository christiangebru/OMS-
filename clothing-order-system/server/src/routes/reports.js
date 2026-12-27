import { Router } from "express";
import { query, validationResult } from "express-validator";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { hasCapability, requireCapability } from "../middleware/permissions.js";
import { isTopLevelItem } from "../utils/productionModel.js";
import { fabricSection, garmentMoney, garmentSection, headline, isGarment, readPieces, tally, timeSteps } from "../utils/garmentReport.js";
import { loadPricing } from "../utils/pricing.js";
import { shopDate } from "../utils/shopDate.js";

/**
 * One period, the whole business: orders, workshop, people, customers, and
 * (for logins that see business totals) money.
 */
const router = Router();
router.use(requireAuth, requireCapability("distribution"));

const HOUR = 36e5;
const sum = (rows, f) => rows.reduce((n, r) => n + (Number(f(r)) || 0), 0);

router.get("/", query("from").isDate(), query("to").isDate(), async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ message: "Choose the dates." });
  // Dates are the shop's (Addis) days.
  const from = new Date(`${req.query.from}T00:00:00+03:00`);
  const to = new Date(`${req.query.to}T23:59:59.999+03:00`);
  const range = { gte: from, lte: to };
  if (to < from) return res.status(400).json({ message: "The last day can't be before the first day." });
  // The same number of days just before, to compare with.
  const before = { gte: new Date(from.getTime() - (to - from + 1)), lt: from };
  const money = hasCapability(req.user.role, "money.totals");

  const [taken, earlier, { plan }, cancelled, deliveredLogs, lateNow, steps, trips, alterations, newCustomers, staff] = await Promise.all([
    prisma.order.findMany({
      where: { createdAt: range, cancelledAt: null },
      include: { customer: true, items: true }
    }),
    prisma.order.findMany({ where: { createdAt: before, cancelledAt: null }, include: { items: true } }),
    loadPricing(),
    prisma.order.findMany({ where: { cancelledAt: range }, select: { cancelReason: true } }),
    prisma.productionLog.findMany({ where: { toStatus: "delivered", createdAt: range }, select: { mongoOrderId: true, createdAt: true } }),
    prisma.order.count({
      where: {
        cancelledAt: null,
        requiredCompletionDate: { lt: shopDate() },
        productionStatus: { notIn: ["completed", "ready_to_pack", "ready_for_pickup", "delivered"] }
      }
    }),
    prisma.stageCheckpoint.findMany({
      where: { checkedOutAt: range, stage: { notIn: ["RECEIVED", "OFF_SITE", "SHOWROOM", "READY", "PACKAGING", "DELIVERED"] } },
      select: { stage: true, checkedInAt: true, startedAt: true, checkedOutAt: true, checkedInByStaffId: true }
    }),
    prisma.stageCheckpoint.findMany({
      where: { stage: "OFF_SITE", checkedInAt: range },
      select: { offSiteHandlerName: true, expectedReturnAt: true, checkedOutAt: true }
    }),
    prisma.productionLog.count({ where: { action: "send_back", createdAt: range } }),
    prisma.customer.count({ where: { createdAt: range } }),
    prisma.staff.findMany({ select: { id: true, name: true } })
  ]);

  const made = taken.filter((o) => !o.forStock);
  const pieces = await readPieces(taken, plan);

  // Handed over in the period, and how many of those were on or before the day promised.
  const deliveredAt = new Map(deliveredLogs.map((l) => [l.mongoOrderId, l.createdAt]));
  const delivered = await prisma.order.findMany({
    where: { id: { in: [...deliveredAt.keys()].filter(Boolean) }, cancelledAt: null, forStock: false },
    select: { id: true, createdAt: true, requiredCompletionDate: true }
  });
  const onTime = delivered.filter((o) => shopDate(deliveredAt.get(o.id)) <= shopDate(o.requiredCompletionDate)).length;

  const waits = delivered.map((o) => (shopDate(deliveredAt.get(o.id)) - shopDate(o.createdAt)) / (24 * HOUR));

  const garments = made.flatMap((o) => o.items.filter(isTopLevelItem));
  const names = new Map(staff.map((s) => [s.id, s.name]));
  const byStage = tally(steps, (c) => c.stage).map(({ name, value }) => {
    const hours = steps.filter((c) => c.stage === name).map((c) => (c.checkedOutAt - (c.startedAt || c.checkedInAt)) / HOUR);
    return { stage: name, done: value, hours: Math.round((sum(hours, (h) => h) / hours.length) * 10) / 10 };
  });
  const makerOf = (t) => t.offSiteHandlerName?.trim() || "Not named";
  const lateTrip = (t) => t.expectedReturnAt && shopDate(t.checkedOutAt || new Date()) > shopDate(t.expectedReturnAt);
  const customers = new Map();
  for (const o of made) {
    const c = customers.get(o.customerId) || { name: o.customer?.name || "—", orders: 0, value: 0 };
    c.orders += 1;
    c.value += o.totalAgreedPrice || 0;
    customers.set(o.customerId, c);
  }

  const returning = await prisma.order.groupBy({
    by: ["customerId"],
    where: { customerId: { in: [...customers.keys()] }, createdAt: { lt: from }, cancelledAt: null }
  });
  const time = timeSteps(req.query.from, req.query.to);
  const points = time.steps.map((at) => ({ at, orders: [], pieces: [] }));
  for (const o of taken) points[time.stepOf(o.createdAt)]?.orders.push(o);
  for (const p of pieces) points[time.stepOf(p.at)]?.pieces.push(p);
  const weekday = Array(7).fill(0);
  for (const o of made) weekday[(shopDate(o.createdAt).getUTCDay() + 6) % 7] += 1;

  const body = {
    from: req.query.from,
    to: req.query.to,
    orders: {
      taken: made.length,
      garments: sum(pieces.filter((p) => isGarment(p) && !p.forStock), (p) => p.qty),
      delivered: delivered.length,
      onTime,
      lateNow,
      cancelled: cancelled.length,
      days: waits.length ? Math.round(sum(waits, (d) => d) / waits.length) : null,
      rush: made.filter((o) => o.priority === "RUSH").length,
      weekday,
      cancelReasons: tally(cancelled, (o) => o.cancelReason),
      byType: tally(garments, (g) => g.clothingType, (g) => g.quantity || 1)
    },
    garments: garmentSection(pieces),
    fabric: fabricSection(pieces),
    trend: { by: time.by, points: points.map((p) => ({ at: p.at, ...headline(p.orders, p.pieces) })) },
    before: headline(earlier, await readPieces(earlier, plan)),
    workshop: {
      steps: steps.length,
      alterations,
      byStage,
      byWorker: tally(steps, (c) => names.get(c.checkedInByStaffId)),
      makers: tally(trips, makerOf).map(({ name, value }) => ({
        name,
        trips: value,
        late: trips.filter((t) => makerOf(t).toLowerCase() === name.toLowerCase() && lateTrip(t)).length
      }))
    },
    customers: {
      new: newCustomers,
      ordered: customers.size,
      returning: returning.length,
      top: [...customers.values()]
        .sort((a, b) => (money ? b.value - a.value : b.orders - a.orders))
        .slice(0, 8)
        .map(({ name, orders, value }) => (money ? { name, orders, value } : { name, orders }))
    }
  };

  if (money) {
    const [payments, paidBefore, open, pay] = await Promise.all([
      prisma.payment.findMany({ where: { paidAt: range }, select: { amount: true, paidAt: true, method: true } }),
      prisma.payment.aggregate({ where: { paidAt: before }, _sum: { amount: true } }),
      prisma.order.findMany({ where: { cancelledAt: null }, select: { totalAgreedPrice: true, depositPaid: true } }),
      prisma.payLine.findMany({ where: { at: range, type: { in: ["earning", "design_fee_in", "design_fee_out"] } }, select: { amount: true } })
    ]);
    // Day by day for up to a month, then month by month.
    const monthly = to - from > 62 * 24 * HOUR;
    const trend = tally(payments, (p) => shopDate(p.paidAt).toISOString().slice(0, monthly ? 7 : 10), (p) => p.amount).sort((a, b) => a.name.localeCompare(b.name));
    for (const p of body.trend.points) p.received = 0;
    for (const p of payments) {
      const point = body.trend.points[time.stepOf(p.paidAt)];
      if (point) point.received += p.amount;
    }
    body.before.received = paidBefore._sum.amount || 0;
    const orderValue = sum(made, (o) => o.totalAgreedPrice);
    body.money = {
      ...garmentMoney(pieces),
      averageOrder: made.length ? Math.round(orderValue / made.length) : 0,
      received: sum(payments, (p) => p.amount),
      orderValue,
      discounts: sum(made, (o) => o.discountAmount),
      owedNow: sum(open, (o) => Math.max(0, (o.totalAgreedPrice || 0) - (o.depositPaid || 0))),
      workersEarned: Math.round(sum(pay, (l) => l.amount)),
      byMethod: tally(payments, (p) => p.method, (p) => p.amount),
      monthly,
      trend
    };
  }
  res.json(body);
});

export default router;
