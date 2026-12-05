import { Router } from "express";
import { body, param, validationResult } from "express-validator";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCapability } from "../middleware/permissions.js";
import { listStock } from "../utils/stock.js";

/** Ready-made pieces made in the workshop for stock. */
const router = Router();
router.use(requireAuth);

router.get("/", requireCapability("orders.read"), async (_req, res) => {
  const pieces = await listStock();
  const count = (s) => pieces.filter((p) => p.status === s).length;
  res.json({
    pieces,
    counts: { in_production: count("in_production"), in_stock: count("in_stock"), sold: count("sold") }
  });
});

/** Set one piece's sale price (front desk, admin, owner). */
router.patch(
  "/items/:id/price",
  requireCapability("payments.write"),
  param("id").notEmpty(),
  body("price").isFloat({ min: 0 }).withMessage("Enter a price of 0 or more"),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ message: errors.array()[0]?.msg });
    const item = await prisma.orderItem.findUnique({ where: { id: req.params.id }, include: { orderRel: { select: { forStock: true } } } });
    if (!item || !item.orderRel?.forStock) return res.status(404).json({ message: "Ready-made piece not found" });
    const price = Math.round(Number(req.body.price) * 100) / 100;
    await prisma.orderItem.update({ where: { id: item.id }, data: { unitPrice: price, lineTotal: price } });
    res.json({ _id: item.id, unitPrice: price });
  }
);

export default router;
