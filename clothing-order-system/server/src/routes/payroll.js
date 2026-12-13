import { Router } from "express";
import { body, param, query, validationResult } from "express-validator";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCapability } from "../middleware/permissions.js";
import { DEFAULT_TENANT_ID } from "../config/tenant.js";
import { isRecordId } from "../utils/recordId.js";
import { newId } from "../utils/ids.js";
import { offSiteWindows } from "../utils/offSite.js";
import { canonicalStage } from "../utils/productionModel.js";
import {
  DENSITIES,
  EMBROIDERY_TYPES,
  OWNER_LINE_TYPES,
  PAY_LEVELS,
  PAY_METHODS,
  PAY_TYPES,
  RATE_KINDS,
  SIZE_GROUPS,
  WIDTH_BANDS,
  num,
  round2,
  serializeLine,
  shopDate
} from "../utils/payroll.js";

/**
 * Payroll (owner only): price lists, each worker's and outside maker's pay
 * log, payday. Earnings are written by the scans (utils/payroll.js); here the
 * owner only reads them and records payments, advances, salaries and corrections.
 */
const router = Router();
router.use(requireAuth, requireCapability("payroll"));

function bad(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({ errors: errors.array(), message: errors.array()[0]?.msg });
  return true;
}

const EARN_TYPES = ["earning", "design_fee_in", "salary"];
const PAID_TYPES = ["payment", "advance"];

/** Everything the price-list screen needs to draw its tables. */
router.get("/options", async (_req, res) => {
  const types = await prisma.clothingTypeConfig.findMany({ orderBy: { label: "asc" } });
  const offSiteWork = [];
  for (const t of types) {
    const windows = offSiteWindows(t.stageSequence || [], t.offSiteStages || []);
    for (const w of windows) {
      const work = w.stages.map((s) => canonicalStage(s) || s).join("+");
      if (!offSiteWork.some((o) => o.clothingType === t.key && o.work === work)) {
        offSiteWork.push({ clothingType: t.key, work });
      }
    }
  }
  res.json({
    embroideryTypes: EMBROIDERY_TYPES,
    densities: DENSITIES,
    widthBands: WIDTH_BANDS.map((b) => b.key),
    payLevels: PAY_LEVELS,
    sizeGroups: SIZE_GROUPS,
    payTypes: PAY_TYPES,
    methods: PAY_METHODS,
    clothingTypes: types.map((t) => ({
      key: t.key,
      label: t.label,
      active: t.active,
      hasDesign: (t.stageSequence || []).includes("DESIGN"),
      hasEmbroidery: (t.stageSequence || []).includes("EMBROIDERY"),
      hasSewing: (t.stageSequence || []).some((s) => ["SEWING_CUTTING", "FINAL_SEWING", "CUTTING", "SEWING"].includes(s)),
      offSiteStages: t.offSiteStages || []
    })),
    offSiteWork
  });
});

function serializeList(l, used = false) {
  return {
    _id: l.id,
    startsOn: l.startsOn.toISOString().slice(0, 10),
    note: l.note,
    used,
    createdAt: l.createdAt,
    rates: (l.rates || []).map((r) => ({
      kind: r.kind,
      clothingType: r.clothingType,
      sizeGroup: r.sizeGroup,
      embroideryType: r.embroideryType,
      widthBand: r.widthBand,
      payLevel: r.payLevel,
      work: r.work,
      minPrice: num(r.minPrice),
      maxPrice: num(r.maxPrice)
    }))
  };
}

async function usedListIds() {
  const rows = await prisma.payLine.groupBy({ by: ["priceListId"], where: { priceListId: { not: null } } });
  return new Set(rows.map((r) => r.priceListId));
}

router.get("/price-lists", async (_req, res) => {
  const lists = await prisma.priceList.findMany({
    where: { tenantId: DEFAULT_TENANT_ID },
    orderBy: { startsOn: "desc" },
    include: { rates: true }
  });
  const used = await usedListIds();
  const today = shopDate();
  const current = lists.find((l) => l.startsOn <= today) || null;
  res.json({ lists: lists.map((l) => serializeList(l, used.has(l.id))), currentId: current?.id || null });
});

function cleanRates(raw) {
  const out = new Map();
  for (const r of Array.isArray(raw) ? raw : []) {
    if (!RATE_KINDS.includes(r?.kind)) continue;
    const min = round2(Math.max(0, Number(r.minPrice) || 0));
    const max = round2(Math.max(min, Number(r.maxPrice ?? r.minPrice) || 0));
    if (!min && !max) continue; // an empty cell is no price
    const row = {
      kind: r.kind,
      clothingType: String(r.clothingType || ""),
      sizeGroup: SIZE_GROUPS.includes(r.sizeGroup) ? r.sizeGroup : "",
      embroideryType: String(r.embroideryType || ""),
      widthBand: WIDTH_BANDS.some((b) => b.key === r.widthBand) ? r.widthBand : "",
      payLevel: PAY_LEVELS.includes(r.payLevel) ? r.payLevel : "",
      work: String(r.work || ""),
      minPrice: min,
      maxPrice: r.kind === "embroidery" ? max : min
    };
    const key = [row.kind, row.clothingType, row.sizeGroup, row.embroideryType, row.widthBand, row.payLevel, row.work].join("|");
    out.set(key, row);
  }
  return [...out.values()];
}

/** A new price list from a start date (optionally a copy of another one's rates). */
router.post(
  "/price-lists",
  body("startsOn").isISO8601().withMessage("Choose the date the prices start"),
  body("note").optional().isString().isLength({ max: 200 }),
  body("copyFromId").optional({ checkFalsy: true }).custom(isRecordId),
  body("rates").optional().isArray(),
  async (req, res) => {
    if (bad(req, res)) return;
    const startsOn = new Date(String(req.body.startsOn).slice(0, 10));
    const exists = await prisma.priceList.findFirst({ where: { tenantId: DEFAULT_TENANT_ID, startsOn } });
    if (exists) return res.status(409).json({ message: "A price list already starts on that date." });
    let rates = cleanRates(req.body.rates);
    if (!req.body.rates && req.body.copyFromId) {
      const from = await prisma.priceList.findUnique({ where: { id: req.body.copyFromId }, include: { rates: true } });
      if (!from) return res.status(404).json({ message: "Price list not found" });
      rates = cleanRates(from.rates.map((r) => ({ ...r, minPrice: num(r.minPrice), maxPrice: num(r.maxPrice) })));
    }
    const list = await prisma.priceList.create({
      data: {
        tenantId: DEFAULT_TENANT_ID,
        startsOn,
        note: String(req.body.note || ""),
        createdByUserId: req.user.id,
        rates: { create: rates }
      },
      include: { rates: true }
    });
    res.status(201).json(serializeList(list));
  }
);

/** Change a list's prices. Only while no pay line uses it: after that, start a new list. */
router.put(
  "/price-lists/:id",
  param("id").custom(isRecordId),
  body("rates").isArray(),
  body("note").optional().isString().isLength({ max: 200 }),
  async (req, res) => {
    if (bad(req, res)) return;
    const list = await prisma.priceList.findUnique({ where: { id: req.params.id } });
    if (!list) return res.status(404).json({ message: "Price list not found" });
    const used = await prisma.payLine.count({ where: { priceListId: list.id } });
    if (used) {
      return res.status(409).json({
        message: "Workers have already been paid from this price list. Save the new prices as a new list with a start date."
      });
    }
    const rates = cleanRates(req.body.rates);
    const fresh = await prisma.$transaction(async (tx) => {
      await tx.payRate.deleteMany({ where: { priceListId: list.id } });
      if (rates.length) await tx.payRate.createMany({ data: rates.map((r) => ({ ...r, priceListId: list.id })) });
      return tx.priceList.update({
        where: { id: list.id },
        data: req.body.note !== undefined ? { note: String(req.body.note) } : {},
        include: { rates: true }
      });
    });
    res.json(serializeList(fresh));
  }
);

async function lastPayday(scope) {
  const run = await prisma.payRun.findFirst({
    where: { tenantId: DEFAULT_TENANT_ID, scope },
    orderBy: { ranAt: "desc" }
  });
  return run?.ranAt || null;
}

/** One summary row per payee: balance (everything) and what happened since the last payday. */
function summarize(lines, since) {
  const sum = (rows) => round2(rows.reduce((s, l) => s + num(l.amount), 0));
  const recent = since ? lines.filter((l) => l.at > since) : lines;
  return {
    balance: sum(lines),
    carriedOver: sum(since ? lines.filter((l) => l.at <= since) : []),
    earned: sum(recent.filter((l) => EARN_TYPES.includes(l.type))),
    designFees: sum(recent.filter((l) => l.type === "design_fee_out")),
    paid: sum(recent.filter((l) => PAID_TYPES.includes(l.type))),
    corrections: sum(recent.filter((l) => l.type === "correction")),
    pieces: recent.filter((l) => l.type === "earning" || l.type === "design_fee_in").length,
    needsReview: recent.filter((l) => l.needsReview).length
  };
}

router.get("/summary", query("scope").optional().isIn(["staff", "offsite"]), async (req, res) => {
  if (bad(req, res)) return;
  const scope = req.query.scope || "staff";
  const since = await lastPayday(scope);
  const payees =
    scope === "staff"
      ? await prisma.staff.findMany({ where: { tenantId: DEFAULT_TENANT_ID }, orderBy: { name: "asc" } })
      : await prisma.offSiteMaker.findMany({ where: { tenantId: DEFAULT_TENANT_ID }, orderBy: { name: "asc" } });
  const key = scope === "staff" ? "staffId" : "offSiteMakerId";
  const lines = await prisma.payLine.findMany({
    where: { tenantId: DEFAULT_TENANT_ID, [key]: { in: payees.map((p) => p.id) } },
    select: { staffId: true, offSiteMakerId: true, type: true, amount: true, at: true, needsReview: true }
  });
  const byPayee = new Map();
  for (const l of lines) {
    const id = l[key];
    if (!byPayee.has(id)) byPayee.set(id, []);
    byPayee.get(id).push(l);
  }
  const rows = payees
    .map((p) => ({
      _id: p.id,
      name: p.name,
      phone: p.phone || "",
      active: p.active,
      ...(scope === "staff"
        ? { role: p.role, payType: p.payType, payLevel: p.payLevel, monthlySalary: p.monthlySalary == null ? null : num(p.monthlySalary) }
        : {}),
      ...summarize(byPayee.get(p.id) || [], since)
    }))
    // Inactive people only while something is still owed either way.
    .filter((r) => r.active || r.balance !== 0);
  const total = round2(rows.reduce((s, r) => s + Math.max(0, r.balance), 0));
  res.json({ scope, lastPayday: since, rows, totalOwed: total });
});

async function payeeFor(kind, id) {
  return kind === "staff"
    ? prisma.staff.findFirst({ where: { id, tenantId: DEFAULT_TENANT_ID } })
    : prisma.offSiteMaker.findFirst({ where: { id, tenantId: DEFAULT_TENANT_ID } });
}

async function payLog(kind, payee) {
  const key = kind === "staff" ? "staffId" : "offSiteMakerId";
  const since = await lastPayday(kind === "staff" ? "staff" : "offsite");
  const lines = await prisma.payLine.findMany({ where: { [key]: payee.id }, orderBy: { at: "desc" } });
  const ids = [...new Set(lines.map((l) => l.recordedByUserId).filter(Boolean))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  return {
    payee: {
      _id: payee.id,
      name: payee.name,
      phone: payee.phone || "",
      active: payee.active,
      ...(kind === "staff"
        ? {
            role: payee.role,
            payType: payee.payType,
            payLevel: payee.payLevel,
            monthlySalary: payee.monthlySalary == null ? null : num(payee.monthlySalary)
          }
        : { notes: payee.notes || "" })
    },
    lastPayday: since,
    ...summarize(lines, since),
    lines: lines.map((l) => ({ ...serializeLine(l, names), sinceLastPayday: !since || l.at > since }))
  };
}

for (const kind of ["staff", "makers"]) {
  const k = kind === "staff" ? "staff" : "maker";

  router.get(`/${kind}/:id`, param("id").custom(isRecordId), async (req, res) => {
    if (bad(req, res)) return;
    const payee = await payeeFor(k, req.params.id);
    if (!payee) return res.status(404).json({ message: "Not found" });
    res.json(await payLog(k, payee));
  });

  /**
   * Owner lines: payment / advance (lower the balance), salary (adds the
   * month's salary), correction (+ or −, reason required).
   */
  router.post(
    `/${kind}/:id/lines`,
    param("id").custom(isRecordId),
    body("type").isIn(OWNER_LINE_TYPES),
    body("amount").isFloat({ gt: -10000000, lt: 10000000 }),
    body("method").optional({ checkFalsy: true }).isIn(PAY_METHODS),
    body("note").optional().isString().isLength({ max: 300 }),
    body("month").optional({ checkFalsy: true }).matches(/^\d{4}-\d{2}$/),
    async (req, res) => {
      if (bad(req, res)) return;
      const payee = await payeeFor(k, req.params.id);
      if (!payee) return res.status(404).json({ message: "Not found" });
      const { type } = req.body;
      const value = round2(req.body.amount);
      const note = String(req.body.note || "").trim();
      if (!value) return res.status(400).json({ message: "Enter an amount" });
      if (type === "correction" && !note) return res.status(400).json({ message: "A correction needs a reason" });
      if (type !== "correction" && value < 0) return res.status(400).json({ message: "Enter the amount without a minus sign" });
      if (type === "salary" && k !== "staff") return res.status(400).json({ message: "Only workers have a salary" });
      const amount = PAID_TYPES.includes(type) ? -Math.abs(value) : value;
      const month = req.body.month || new Date().toISOString().slice(0, 7);
      const uniqueKey = type === "salary" ? `salary:${payee.id}:${month}` : `${type}:${newId()}`;
      if (type === "salary" && (await prisma.payLine.findUnique({ where: { uniqueKey } }))) {
        return res.status(409).json({ message: `The salary for ${month} is already in the log.` });
      }
      await prisma.payLine.create({
        data: {
          tenantId: DEFAULT_TENANT_ID,
          ...(k === "staff" ? { staffId: payee.id } : { offSiteMakerId: payee.id }),
          type,
          amount,
          method: PAID_TYPES.includes(type) ? req.body.method || "cash" : "",
          note: type === "salary" ? note || `Salary ${month}` : note,
          uniqueKey,
          recordedByUserId: req.user.id
        }
      });
      res.status(201).json(await payLog(k, payee));
    }
  );
}

/** Pay settings of an in-house worker. */
router.patch(
  "/staff/:id/settings",
  param("id").custom(isRecordId),
  body("payType").optional().isIn(PAY_TYPES),
  body("payLevel").optional().isIn(["", ...PAY_LEVELS]),
  body("monthlySalary").optional({ nullable: true }).isFloat({ min: 0 }),
  async (req, res) => {
    if (bad(req, res)) return;
    const payee = await payeeFor("staff", req.params.id);
    if (!payee) return res.status(404).json({ message: "Not found" });
    const data = {};
    if (req.body.payType !== undefined) data.payType = req.body.payType;
    if (req.body.payLevel !== undefined) data.payLevel = req.body.payLevel;
    if (req.body.monthlySalary !== undefined) {
      data.monthlySalary = req.body.monthlySalary === null ? null : round2(req.body.monthlySalary);
    }
    const fresh = await prisma.staff.update({ where: { id: payee.id }, data });
    res.json(await payLog("staff", fresh));
  }
);

/** Payday: closes the week. What is still owed carries over. */
router.post("/payday", body("scope").isIn(["staff", "offsite"]), async (req, res) => {
  if (bad(req, res)) return;
  const run = await prisma.payRun.create({
    data: { tenantId: DEFAULT_TENANT_ID, scope: req.body.scope, byUserId: req.user.id }
  });
  res.status(201).json({ ok: true, ranAt: run.ranAt });
});

export default router;
