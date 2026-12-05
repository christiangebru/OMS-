import { Router } from "express";
import { body, query, validationResult } from "express-validator";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCapability } from "../middleware/permissions.js";
import { resolveScanTarget } from "../utils/scanDetails.js";
import { isTopLevelItem } from "../utils/productionModel.js";
import { resolveStageSequence } from "../utils/stageSequence.js";
import { listStock, stockStatus } from "../utils/stock.js";
import { sellPieces, serializeSale } from "../utils/sales.js";
import { PAYMENT_METHODS } from "../utils/payments.js";

/**
 * The showroom: scan any label and see at once whether it is a ready-made
 * piece for sale (price, specs, Sell) or a customer's custom order (whose it
 * is, its specs, not for sale).
 */
const router = Router();
router.use(requireAuth);

function bad(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({ message: errors.array()[0]?.msg, errors: errors.array() });
  return true;
}

const sequenceCache = new Map();
function sequenceFor(item) {
  const key = `${item.clothingType}|${item.clothingCode}|${(item.skipStages || []).join(",")}`;
  if (!sequenceCache.has(key)) sequenceCache.set(key, resolveStageSequence(item.clothingType, item.clothingCode, item.skipStages));
  return sequenceCache.get(key);
}

async function pieceView(item, order) {
  const [images, checkpoints, sale] = await Promise.all([
    prisma.orderItemImage.findMany({ where: { orderItemId: item.id }, orderBy: [{ sortOrder: "asc" }, { uploadedAt: "asc" }] }),
    prisma.stageCheckpoint.findMany({ where: { orderItemId: item.id } }),
    item.saleId ? prisma.sale.findUnique({ where: { id: item.saleId } }) : null
  ]);
  const status = await stockStatus({ ...item, checkpoints }, order, sequenceFor);
  return {
    _id: item.id,
    barcodeValue: item.barcodeValue,
    clothingType: item.clothingType,
    clothingCode: item.clothingCode,
    audience: item.audience,
    size: item.size,
    length: item.length,
    fabricType: item.fabricType,
    color: item.color,
    innerFabricColor: item.innerFabricColor,
    neckType: item.neckType,
    handType: item.handType,
    measurements: item.measurements || null,
    notes: item.notes,
    unitPrice: item.unitPrice,
    photos: images.map((i) => i.imageUrl),
    // in_production | in_stock (finished) | sold (ready-made) or given (custom)
    status,
    sale: sale ? { saleNo: sale.saleNo, soldAt: sale.soldAt, soldPrice: item.soldPrice } : null
  };
}

async function orderSummary(order) {
  const customer = order.customerId ? await prisma.customer.findUnique({ where: { id: order.customerId } }) : null;
  return {
    orderId: order.orderId,
    forStock: order.forStock,
    productionStatus: order.productionStatus,
    dueDate: order.requiredCompletionDate,
    priority: order.priority,
    customer: customer && !customer.isStock ? { _id: customer.id, name: customer.name, phone: customer.phone } : null,
    balance: Math.max(0, (order.totalAgreedPrice || 0) - (order.depositPaid || 0))
  };
}

router.get("/lookup", requireCapability("orders.read"), query("code").trim().notEmpty().withMessage("Scan or type a code"), async (req, res) => {
  if (bad(req, res)) return;
  let target;
  try {
    target = await resolveScanTarget(req.query.code);
  } catch (e) {
    return res.status(e.status || 500).json({ message: e.status === 404 ? "No piece or order with that code" : e.message });
  }
  if (target.kind === "item") {
    let item = target.item;
    // A part label (wrist, body…) stands for its garment.
    if (!isTopLevelItem(item) && item.parentItemId) {
      item = (await prisma.orderItem.findUnique({ where: { id: item.parentItemId } })) || item;
    }
    const order = await prisma.order.findUnique({ where: { id: item.order } });
    return res.json({
      kind: order.forStock ? "ready_made" : "custom",
      order: await orderSummary(order),
      piece: await pieceView(item, order)
    });
  }
  const order = target.order;
  const items = (await prisma.orderItem.findMany({ where: { order: order.id }, orderBy: { itemIndex: "asc" } })).filter(isTopLevelItem);
  res.json({
    kind: order.forStock ? "ready_made_batch" : "custom",
    order: await orderSummary(order),
    pieces: await Promise.all(items.map((it) => pieceView(it, order)))
  });
});

/** Finished pieces on the shelf, to add to a sale without scanning. */
router.get("/pieces", requireCapability("orders.read"), async (_req, res) => {
  res.json({ pieces: (await listStock()).filter((p) => p.status === "in_stock") });
});

router.post(
  "/sales",
  requireCapability("payments.write"),
  body("itemIds").isArray({ min: 1 }).withMessage("Add at least one piece"),
  body("method").optional().isIn(PAYMENT_METHODS),
  body("customerName").optional().isString(),
  body("customerPhone").optional().isString(),
  body("note").optional().isString(),
  async (req, res) => {
    if (bad(req, res)) return;
    try {
      const { sale, items } = await prisma.$transaction((tx) => sellPieces({ ...req.body, userId: req.user.id }, tx));
      const fresh = await prisma.orderItem.findMany({ where: { id: { in: items.map((i) => i.id) } } });
      res.status(201).json(serializeSale(sale, fresh, new Map([[req.user.id, req.user.name]])));
    } catch (e) {
      res.status(e.status || 500).json({ message: e.message || "Could not record the sale" });
    }
  }
);

/** Today's showroom sales, for the cash drawer. */
router.get("/sales/today", requireCapability("money.view"), async (_req, res) => {
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  const sales = await prisma.sale.findMany({ where: { soldAt: { gte: from } }, orderBy: { soldAt: "desc" }, include: { items: true } });
  const ids = [...new Set(sales.map((s) => s.soldBy).filter(Boolean))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  res.json({
    sales: sales.map((s) => serializeSale(s, s.items, names)),
    saleTotal: Math.round(sales.reduce((t, s) => t + s.saleTotal, 0) * 100) / 100
  });
});

export default router;
