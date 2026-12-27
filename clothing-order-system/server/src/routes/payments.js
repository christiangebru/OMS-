import { Router } from "express";
import { body, param, validationResult } from "express-validator";
import { checkPaidAt } from "../utils/shopDate.js";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { hasCapability, requireCapability } from "../middleware/permissions.js";
import { PAYMENT_METHODS, ensurePaymentHistory, listPayments, recordPayment, serializePayment, syncPaidTotal } from "../utils/payments.js";
import { lockOrder } from "../utils/orderLock.js";
import { handOverItems } from "../utils/orderPack.js";
import { isTopLevelItem } from "../utils/productionModel.js";

const router = Router();
router.use(requireAuth);

function bad(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({ errors: errors.array(), message: errors.array()[0]?.msg });
  return true;
}

async function findOrder(orderId) {
  return prisma.order.findUnique({ where: { orderId } });
}

async function moneyState(order) {
  const payments = await listPayments(order.id);
  const paid = order.depositPaid || 0;
  return {
    orderId: order.orderId,
    orderedAt: order.createdAt,
    totalAgreedPrice: order.totalAgreedPrice || 0,
    paid,
    balance: Math.max(0, (order.totalAgreedPrice || 0) - paid),
    payments
  };
}

/** Everyone who still owes money (delivered orders included), oldest order first. */
router.get("/owed", requireCapability("money.view"), async (req, res) => {
  const orders = await prisma.order.findMany({
    where: { cancelledAt: null },
    orderBy: { createdAt: "asc" },
    include: {
      customer: { select: { id: true, name: true, phone: true, trusted: true } },
      items: { select: { itemKind: true, parentItemId: true, handedOverAt: true } },
      payments: { select: { paidAt: true }, orderBy: { paidAt: "desc" }, take: 1 }
    }
  });
  const rows = orders
    .map((o) => {
      const balance = Math.max(0, (o.totalAgreedPrice || 0) - (o.depositPaid || 0));
      const top = o.items.filter(isTopLevelItem);
      return {
        orderId: o.orderId,
        createdAt: o.createdAt,
        requiredCompletionDate: o.requiredCompletionDate,
        productionStatus: o.productionStatus,
        customer: o.customer ? { _id: o.customer.id, name: o.customer.name, phone: o.customer.phone, trusted: o.customer.trusted } : null,
        totalAgreedPrice: o.totalAgreedPrice || 0,
        paid: o.depositPaid || 0,
        balance,
        handedOver: top.filter((i) => i.handedOverAt).length,
        garments: top.length,
        lastPaymentAt: o.payments[0]?.paidAt || null
      };
    })
    .filter((r) => r.balance > 0);
  // The grand total is a business figure: the owner's only.
  const total = hasCapability(req.user.role, "money.totals") ? rows.reduce((s, r) => s + r.balance, 0) : null;
  res.json({ rows, total });
});

/** Every payment from one customer, newest first, with its order. */
router.get("/customer/:customerId", requireCapability("money.view"), param("customerId").notEmpty(), async (req, res) => {
  if (bad(req, res)) return;
  const orders = await prisma.order.findMany({ where: { customerId: req.params.customerId }, select: { id: true, orderId: true } });
  for (const o of orders) await ensurePaymentHistory(o);
  const rows = await prisma.payment.findMany({
    where: { orderId: { in: orders.map((o) => o.id) } },
    orderBy: { paidAt: "desc" }
  });
  const ids = [...new Set(rows.map((r) => r.recordedBy).filter(Boolean))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  const orderIds = new Map(orders.map((o) => [o.id, o.orderId]));
  res.json({ payments: rows.map((r) => ({ ...serializePayment(r, names), orderId: orderIds.get(r.orderId) })) });
});

router.get("/order/:orderId", requireCapability("money.view"), param("orderId").notEmpty(), async (req, res) => {
  if (bad(req, res)) return;
  const order = await findOrder(req.params.orderId);
  if (!order) return res.status(404).json({ message: "Order not found" });
  res.json(await moneyState(order));
});

router.post(
  "/order/:orderId",
  requireCapability("payments.write"),
  param("orderId").notEmpty(),
  body("amount").isFloat({ gt: 0 }).withMessage("Enter an amount above 0"),
  body("method").optional().isIn(PAYMENT_METHODS),
  body("paidAt").optional({ checkFalsy: true }).isISO8601(),
  body("note").optional().isString(),
  async (req, res) => {
    if (bad(req, res)) return;
    const order = await findOrder(req.params.orderId);
    if (!order) return res.status(404).json({ message: "Order not found" });
    const requestId = String(req.body.clientRequestId || "").slice(0, 64) || null;
    // A retry of a payment that was already saved is not taken again.
    const replay = async () => {
      const made = requestId && (await prisma.payment.findUnique({ where: { clientRequestId: requestId } }));
      if (!made || made.orderId !== order.id) return false;
      if (made.amount !== Number(req.body.amount)) {
        res.status(409).json({ message: `A payment of ${made.amount} was already saved. Check the list before adding more.` });
      } else {
        res.status(200).json(await moneyState(await findOrder(order.orderId)));
      }
      return true;
    };
    if (await replay()) return;
    try {
      checkPaidAt(req.body.paidAt, order.createdAt);
      await prisma.$transaction((tx) => recordPayment(order, { ...req.body, clientRequestId: requestId, userId: req.user.id }, tx));
      const fresh = await findOrder(order.orderId);
      res.status(201).json(await moneyState(fresh));
    } catch (e) {
      if (e.code === "P2002" && (await replay())) return;
      res.status(e.status || 500).json({ message: e.message || "Could not record the payment" });
    }
  }
);

router.delete("/:id", requireCapability("payments.delete"), param("id").notEmpty(), async (req, res) => {
  if (bad(req, res)) return;
  const payment = await prisma.payment.findUnique({ where: { id: req.params.id } });
  if (!payment) return res.status(404).json({ message: "Payment not found" });
  await prisma.$transaction(async (tx) => {
    await lockOrder(tx, payment.orderId);
    await tx.payment.deleteMany({ where: { id: payment.id } });
    await syncPaidTotal(payment.orderId, tx);
  });
  const order = await prisma.order.findUnique({ where: { id: payment.orderId } });
  res.json(await moneyState(order));
});

/** Part delivery: hand over chosen finished garments now. */
router.post(
  "/order/:orderId/hand-over",
  requireCapability("orders.write"),
  param("orderId").notEmpty(),
  body("itemIds").isArray({ min: 1 }),
  async (req, res) => {
    if (bad(req, res)) return;
    const order = await findOrder(req.params.orderId);
    if (!order) return res.status(404).json({ message: "Order not found" });
    if (order.cancelledAt) return res.status(400).json({ message: "This order was cancelled." });
    try {
      const r = await prisma.$transaction((tx) =>
        handOverItems(order, { itemIds: req.body.itemIds.map(String), userId: req.user.id, notes: req.body.notes }, tx)
      );
      res.json({
        ok: true,
        delivered: r.order.productionStatus === "delivered",
        handedOver: r.handedOver,
        left: r.left,
        message: r.left ? `Handed over ${r.handedOver}. ${r.left} still to give.` : "Everything handed over — order delivered."
      });
    } catch (e) {
      res.status(e.status || 500).json({ message: e.message || "Could not hand over" });
    }
  }
);

export default router;
