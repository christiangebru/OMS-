import { Router } from "express";
import { body, param, query, validationResult } from "express-validator";
import { prisma } from "../db/prisma.js";
import { s, sMany } from "../utils/serialize.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCapability } from "../middleware/permissions.js";
import { DEFAULT_TENANT_ID } from "../config/tenant.js";
import { normalizePhone, phoneVariants } from "../utils/migrateHelpers.js";
import { isRecordId } from "../utils/recordId.js";

const router = Router();
router.use(requireAuth);

async function phoneTaken(phone, exceptId) {
  return prisma.customer.findFirst({
    where: { tenantId: DEFAULT_TENANT_ID, phone: { in: phoneVariants(phone) }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true }
  });
}

router.get("/", query("q").optional().isString(), async (req, res) => {
  // The built-in ready-made stock record is not a customer.
  const where = { tenantId: DEFAULT_TENANT_ID, isStock: false };
  const q = (req.query.q || "").trim();
  if (q) {
    const digits = q.replace(/[^\d+]/g, "");
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      // Only search phones when the text has digits ("" would match everyone).
      // A full number matches however it was saved (0911… or +251911…).
      ...(digits ? [{ phone: { contains: digits.replace(/^(?:\+?251|0)(?=[79]\d{8}$)/, "") } }] : []),
      { email: { contains: q, mode: "insensitive" } }
    ];
  }

  const customers = await prisma.customer.findMany({
    where,
    orderBy: { name: "asc" },
    take: 100
  });
  const ids = customers.map((c) => c.id);
  const orderAgg = ids.length
    ? await prisma.order.groupBy({
        by: ["customerId"],
        where: { customerId: { in: ids } },
        _count: { _all: true },
        _max: { createdAt: true }
      })
    : [];
  const stats = new Map(orderAgg.map((r) => [r.customerId, r]));

  const openOrders = ids.length
    ? await prisma.order.findMany({
        where: { customerId: { in: ids }, cancelledAt: null, productionStatus: { notIn: ["delivered"] } },
        select: {
          customerId: true,
          totalAgreedPrice: true,
          depositPaid: true,
          productionStatus: true,
          _count: { select: { items: true } }
        }
      })
    : [];
  const extra = new Map();
  for (const o of openOrders) {
    const cur = extra.get(o.customerId) || { outstanding: 0, active: 0 };
    cur.outstanding += Math.max(0, (o.totalAgreedPrice || 0) - (o.depositPaid || 0));
    if (!["completed", "ready_to_pack", "ready_for_pickup", "delivered"].includes(o.productionStatus)) cur.active += o._count.items;
    extra.set(o.customerId, cur);
  }

  res.json(
    customers.map((c) => {
      const st = stats.get(c.id);
      const ex = extra.get(c.id);
      return {
        ...s(c),
        orderCount: st?._count?._all || 0,
        lastOrderDate: st?._max?.createdAt || null,
        outstandingBalance: ex?.outstanding || 0,
        activeGarmentCount: ex?.active || 0
      };
    })
  );
});

router.get("/:id", param("id").custom(isRecordId), async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const customer = await prisma.customer.findFirst({
    where: { id: req.params.id, tenantId: DEFAULT_TENANT_ID }
  });
  if (!customer) return res.status(404).json({ message: "Customer not found" });

  const [measurements, orders] = await Promise.all([
    prisma.measurement.findMany({
      where: { customerId: customer.id },
      orderBy: { recordedAt: "desc" }
    }),
    prisma.order.findMany({
      where: { customerId: customer.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        items: {
          orderBy: { createdAt: "asc" },
          include: { images: { orderBy: [{ sortOrder: "asc" }, { uploadedAt: "asc" }] } }
        }
      }
    })
  ]);

  res.json({
    ...s(customer),
    measurements: sMany(measurements),
    orders: orders.map((o) => ({
      _id: o.id,
      orderId: o.orderId,
      productionStatus: o.productionStatus,
      cancelledAt: o.cancelledAt,
      priority: o.priority,
      totalAgreedPrice: o.totalAgreedPrice,
      depositPaid: o.depositPaid,
      requiredCompletionDate: o.requiredCompletionDate,
      createdAt: o.createdAt,
      items: o.items.map((it) => ({
        _id: it.id,
        clothingCode: it.clothingCode,
        clothingType: it.clothingType,
        fabricType: it.fabricType,
        color: it.color,
        innerFabricColor: it.innerFabricColor || "",
        length: it.length || "",
        quantity: it.quantity,
        notes: it.notes,
        wearerName: it.wearerName || "",
        tiletColor: it.tiletColor || "",
        tiletPattern: it.tiletPattern || "",
        ownFabric: Boolean(it.ownFabric),
        neckType: it.neckType,
        handType: it.handType,
        size: it.size,
        measurements: it.measurements,
        productionDays: it.productionDays,
        unitPrice: it.unitPrice,
        difficultyLevel: it.difficultyLevel,
        itemKind: it.itemKind,
        audience: it.audience,
        setChoice: it.setChoice,
        embroideryType: it.embroideryType,
        embroideryWidthCm: it.embroideryWidthCm,
        embroideryLengthCm: it.embroideryLengthCm,
        embroideryDensity: it.embroideryDensity,
        barcodeValue: it.barcodeValue,
        images: sMany(it.images)
      }))
    }))
  });
});

router.post(
  "/",
  requireCapability("customers.write"),
  body("name").trim().notEmpty(),
  body("phone").trim().notEmpty(),
  body("secondaryPhone").optional().isString(),
  body("email").optional().isString(),
  body("address").optional().isString(),
  body("notes").optional().isString(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const phone = normalizePhone(req.body.phone);
    if (!phone) return res.status(400).json({ message: "Invalid phone" });

    if (await phoneTaken(phone)) return res.status(409).json({ message: "Customer with this phone already exists" });

    try {
      const customer = await prisma.customer.create({
        data: {
          tenantId: DEFAULT_TENANT_ID,
          name: req.body.name.trim(),
          phone,
          secondaryPhone: req.body.secondaryPhone ? normalizePhone(req.body.secondaryPhone) : "",
          email: req.body.email ? String(req.body.email).trim() : "",
          address: req.body.address ? String(req.body.address).trim() : "",
          notes: req.body.notes ? String(req.body.notes).trim() : ""
        }
      });
      res.status(201).json(s(customer));
    } catch (e) {
      if (e.code === "P2002") {
        return res.status(409).json({ message: "Customer with this phone already exists" });
      }
      throw e;
    }
  }
);

router.patch(
  "/:id",
  requireCapability("customers.write"),
  param("id").custom(isRecordId),
  body("name").optional().trim().notEmpty(),
  body("phone").optional().trim().notEmpty(),
  body("secondaryPhone").optional().isString(),
  body("email").optional().isString(),
  body("address").optional().isString(),
  body("trusted").optional().isBoolean(),
  body("notes").optional().isString(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const customer = await prisma.customer.findFirst({
      where: { id: req.params.id, tenantId: DEFAULT_TENANT_ID }
    });
    if (!customer) return res.status(404).json({ message: "Customer not found" });

    const data = {};
    if (req.body.name) data.name = req.body.name.trim();
    if (req.body.phone) data.phone = normalizePhone(req.body.phone);
    if (req.body.secondaryPhone !== undefined) {
      data.secondaryPhone = req.body.secondaryPhone
        ? normalizePhone(req.body.secondaryPhone)
        : "";
    }
    if (req.body.email !== undefined) data.email = String(req.body.email).trim();
    if (req.body.address !== undefined) data.address = String(req.body.address).trim();
    if (req.body.notes !== undefined) data.notes = String(req.body.notes).trim();
    if (req.body.trusted !== undefined) data.trusted = Boolean(req.body.trusted);

    if (data.phone && (await phoneTaken(data.phone, customer.id))) {
      return res.status(409).json({ message: "Customer with this phone already exists" });
    }

    try {
      const updated = await prisma.customer.update({ where: { id: customer.id }, data });
      res.json(s(updated));
    } catch (e) {
      if (e.code === "P2002") {
        return res.status(409).json({ message: "Customer with this phone already exists" });
      }
      throw e;
    }
  }
);

router.post(
  "/:id/measurements",
  requireCapability("customers.write"),
  param("id").custom(isRecordId),
  body("chest").optional().isFloat(),
  body("waist").optional().isFloat(),
  body("hip").optional().isFloat(),
  body("shoulder").optional().isFloat(),
  body("sleeveLength").optional().isFloat(),
  body("inseam").optional().isFloat(),
  body("neck").optional().isFloat(),
  body("notes").optional().isString(),
  body("category").optional().isString(),
  body("fields").optional(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const customer = await prisma.customer.findFirst({
      where: { id: req.params.id, tenantId: DEFAULT_TENANT_ID }
    });
    if (!customer) return res.status(404).json({ message: "Customer not found" });

    const num = (v) => (v === undefined || v === null || v === "" ? undefined : Number(v));
    const measurement = await prisma.measurement.create({
      data: {
        customerId: customer.id,
        category: req.body.category || "unspecified",
        chest: num(req.body.chest),
        waist: num(req.body.waist),
        hip: num(req.body.hip),
        shoulder: num(req.body.shoulder),
        sleeveLength: num(req.body.sleeveLength),
        inseam: num(req.body.inseam),
        neck: num(req.body.neck),
        notes: req.body.notes || "",
        fields: req.body.fields && typeof req.body.fields === "object" ? req.body.fields : undefined,
        recordedAt: new Date()
      }
    });

    res.status(201).json(s(measurement));
  }
);

/** Only a record with no history (typed twice, or by mistake) can be removed. */
router.delete("/:id", requireCapability("orders.delete"), param("id").custom(isRecordId), async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ message: "Customer not found" });
  const customer = await prisma.customer.findFirst({
    where: { id: req.params.id, tenantId: DEFAULT_TENANT_ID, isStock: false },
    include: { _count: { select: { orders: true } } }
  });
  if (!customer) return res.status(404).json({ message: "Customer not found" });
  if (customer._count.orders) return res.status(409).json({ message: "This customer has orders and cannot be deleted." });
  await prisma.customer.delete({ where: { id: customer.id } });
  res.status(204).send();
});

/** A measurement typed wrongly. Garments already ordered keep their own numbers. */
router.delete("/:id/measurements/:measurementId", requireCapability("customers.write"), async (req, res) => {
  const { count } = await prisma.measurement.deleteMany({
    where: { id: String(req.params.measurementId), customerId: String(req.params.id) }
  });
  if (!count) return res.status(404).json({ message: "Measurement not found" });
  res.status(204).send();
});

export default router;
