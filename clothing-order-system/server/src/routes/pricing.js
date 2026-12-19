import { Router } from "express";
import { body, validationResult } from "express-validator";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { hasCapability, requireCapability } from "../middleware/permissions.js";
import { DEFAULT_TENANT_ID } from "../config/tenant.js";
import { isRecordId } from "../utils/recordId.js";
import { BOUGHT, CHARTS, FABRICS, SIZES, mergePlan } from "../utils/fabric.js";
import { estimateOrder, isReturningCustomer, loadPricing, orderDiscount } from "../utils/pricing.js";

const router = Router();
router.use(requireAuth);

function bad(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({ errors: errors.array(), message: errors.array()[0]?.msg });
  return true;
}

async function settingsView() {
  const [{ settings, plan, list }, types] = await Promise.all([loadPricing(), prisma.clothingTypeConfig.findMany()]);
  return {
    configured: Boolean(settings),
    marginPercent: settings?.marginPercent ?? 0,
    generalAmount: settings?.generalAmount ?? 0,
    hasPayPrices: Boolean(list?.rates.length),
    fabricNames: FABRICS,
    sizes: SIZES,
    charts: Object.entries(CHARTS).map(([key, c]) => ({ key, ...c })),
    bought: BOUGHT.map((key) => ({ key, label: types.find((t) => t.key === key)?.label || key })),
    plan
  };
}

router.get("/settings", requireCapability("pricing"), async (_req, res) => res.json(await settingsView()));

router.put(
  "/settings",
  requireCapability("pricing"),
  body("marginPercent").isFloat({ min: 0, max: 1000 }).withMessage("Margin must be a percentage"),
  body("generalAmount").isFloat({ min: 0 }).withMessage("General amount must be zero or more"),
  body("plan").isObject().withMessage("Fabric figures are missing"),
  async (req, res) => {
    if (bad(req, res)) return;
    const tenantId = DEFAULT_TENANT_ID;
    const data = {
      marginPercent: Number(req.body.marginPercent),
      generalAmount: Number(req.body.generalAmount),
      fabric: mergePlan(req.body.plan)
    };
    await prisma.pricingSettings.upsert({ where: { tenantId }, create: { tenantId, ...data }, update: data });
    res.json(await settingsView());
  }
);

/** Prices and discount for an order being taken. Costs and margin are shown to the owner only. */
router.post(
  "/quote",
  requireCapability("money.view"),
  body("items").isArray({ min: 1, max: 100 }),
  body("customerId").optional({ checkFalsy: true }).custom(isRecordId),
  async (req, res) => {
    if (bad(req, res)) return;
    const owner = hasCapability(req.user.role, "pricing");
    const items = req.body.items.map((it) => ({ ...it, clothingType: String(it?.clothingType || "") }));
    const pricing = await loadPricing();
    const garments = await estimateOrder(items, pricing, { owner });
    // Garments not priced yet are charged the estimate, as the order screen does.
    const charged = items.map((it, i) => ({ ...it, unitPrice: Number(it.unitPrice) || garments[i]?.price || 0 }));
    const discount = orderDiscount({
      items: charged,
      garments,
      returning: await isReturningCustomer(req.body.customerId),
      groupOrder: Boolean(req.body.groupOrder),
      deposit: req.body.deposit,
      priority: req.body.priority
    });
    res.json({
      enabled: Boolean(pricing.settings),
      owner,
      garments: garments.map((g) => (g && !owner ? { ...g, breakdown: null } : g)),
      discount
    });
  }
);

export default router;
