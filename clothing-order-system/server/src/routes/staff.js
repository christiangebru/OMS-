import { Router } from "express";
import { orderDisplayName } from "../utils/stock.js";
import { body, param, query, validationResult } from "express-validator";
import { prisma } from "../db/prisma.js";
import { s, sMany } from "../utils/serialize.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCapability } from "../middleware/permissions.js";
import { DEFAULT_TENANT_ID } from "../config/tenant.js";
import {
  StaffRole,
  StaffStatus,
  ProductionStage,
  SkillProductionStage,
  normalizeSkillStage,
  skillStageVariants
} from "../constants/production.js";
import { attachStaffBoard } from "../utils/staffBoard.js";
import { decorateQueueRow, splitWorkerQueue } from "../utils/workerQueue.js";
import { isRecordId } from "../utils/recordId.js";

const router = Router();
// Workers and their workload: not for the front desk.
router.use(requireAuth, requireCapability("staff.read"));

async function withSkills(staff) {
  const storedSkills = await prisma.staffSkill.findMany({ where: { staffId: staff.id } });
  // StaffSkill.stage is a String column, so installations created before the
  // atelier terminology can still contain CUTTING/SEWING/READY.  The API
  // contract for the staff-skills UI is canonical, independent of how an old
  // row was stored.  Collapse aliases here rather than rewriting production
  // workflow stages or running a data migration.
  const byStage = new Map();
  for (const skill of storedSkills) {
    const stage = normalizeSkillStage(skill.stage);
    if (!SkillProductionStage.includes(stage)) continue;
    const level = Math.min(5, Math.max(1, Number(skill.level) || 3));
    const current = byStage.get(stage);
    if (!current || level > current.level) byStage.set(stage, { stage, level });
  }
  const skillDetails = [...byStage.values()];
  return {
    ...s(staff),
    skills: skillDetails.map((skill) => skill.stage),
    skillDetails
  };
}

function normalizeSkillInputs(raw, fallbackLevel = 3) {
  const byStage = new Map();
  const rejected = [];
  for (const sk of raw || []) {
    const rawStage = typeof sk === "string" ? sk : sk?.stage;
    const stage = typeof rawStage === "string" ? normalizeSkillStage(rawStage) : rawStage;
    if (SkillProductionStage.includes(stage)) {
      if (sk && typeof sk === "object") {
        const level = Math.min(5, Math.max(1, Number(sk.level) || fallbackLevel));
        byStage.set(stage, { stage, level });
      } else {
        byStage.set(stage, { stage, level: fallbackLevel });
      }
    } else if (!ProductionStage.includes(stage)) {
      // Known non-workstation stages (SHOWROOM, OFF_SITE, …) are not skills:
      // drop them quietly. Only genuinely unknown names are an error.
      rejected.push(rawStage);
    }
  }
  return { skills: [...byStage.values()], rejected };
}

function rejectUnknownSkillStages(res, rejected) {
  if (!rejected.length) return false;
  res.status(400).json({
    message: "Unknown skill stage",
    rejectedStages: rejected.map((stage) => String(stage))
  });
  return true;
}

router.get(
  "/",
  query("role").optional().isIn(StaffRole),
  query("status").optional().isIn(StaffStatus),
  query("includeInactive").optional().isIn(["true", "false", "1", "0"]),
  query("stage").optional().isIn(ProductionStage),
  async (req, res) => {
    const where = { tenantId: DEFAULT_TENANT_ID };
    if (req.query.role) where.role = req.query.role;
    if (req.query.status) where.status = req.query.status;
    const includeInactive =
      req.query.includeInactive === "true" || req.query.includeInactive === "1";
    if (!includeInactive) where.active = true;

    let staff = await prisma.staff.findMany({ where, orderBy: { name: "asc" } });

    if (req.query.stage && req.query.stage !== "OFF_SITE") {
      const skilled = await prisma.staffSkill.findMany({
        where: { stage: { in: skillStageVariants(req.query.stage) } },
        select: { staffId: true }
      });
      const allowed = new Set(skilled.map((sk) => sk.staffId));
      staff = staff.filter((st) => allowed.has(st.id));
    }

    const withSk = await Promise.all(staff.map(withSkills));
    res.json(await attachStaffBoard(prisma, withSk));
  }
);

router.get("/:id/workload", param("id").custom(isRecordId), async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const staff = await prisma.staff.findFirst({
    where: { id: req.params.id, tenantId: DEFAULT_TENANT_ID }
  });
  if (!staff) return res.status(404).json({ message: "Staff not found" });

  const active = await prisma.staffAssignment.findMany({
    where: { staffId: staff.id, completedAt: null, orderItem: { orderRel: { cancelledAt: null } } },
    include: { orderItem: true }
  });
  const activeCount = active.length;

  const completedCount = await prisma.staffAssignment.count({
    where: { staffId: staff.id, completedAt: { not: null }, reassignedAt: null }
  });

  const recentCompletions = await prisma.staffAssignment.findMany({
    where: { staffId: staff.id, completedAt: { not: null }, reassignedAt: null },
    include: { orderItem: true },
    orderBy: { completedAt: "desc" },
    take: 20
  });

  const orderIds = [...new Set(active.map((a) => a.orderItem.order).filter(Boolean))];
  const orders = orderIds.length
    ? await prisma.order.findMany({
        where: { id: { in: orderIds } },
        include: { customer: true }
      })
    : [];
  const orderById = new Map(orders.map((o) => [o.id, o]));
  const now = new Date();
  const overdueItems = active.filter((a) => {
    const o = orderById.get(a.orderItem.order);
    if (!o) return false;
    return (
      o.requiredCompletionDate < now && !["completed", "ready_to_pack", "ready_for_pickup", "delivered"].includes(o.productionStatus)
    );
  });

  const checkpoints = await prisma.stageCheckpoint.findMany({
    where: {
      OR: [{ checkedInByStaffId: staff.id }, { checkedOutByStaffId: staff.id }],
      checkedOutAt: { not: null },
      stage: { notIn: ["RECEIVED", "OFF_SITE"] }
    },
    orderBy: { checkedOutAt: "desc" },
    take: 50
  });

  const durations = checkpoints
    .map((c) => new Date(c.checkedOutAt) - new Date(c.startedAt || c.checkedInAt))
    .filter((d) => d > 0);
  const avgStageDurationMs = durations.length
    ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
    : null;

  const openNow = await prisma.stageCheckpoint.findMany({
    where: { checkedInByStaffId: staff.id, checkedOutAt: null, stage: { notIn: ["RECEIVED", "OFF_SITE"] }, orderItem: { orderRel: { cancelledAt: null } } },
    include: { orderItem: true }
  });

  const assignedItems = active.map((a) => {
    const o = orderById.get(a.orderItem.order);
    return decorateQueueRow(a, o, {
      item: {
        _id: a.orderItem.id,
        clothingType: a.orderItem.clothingType,
        barcodeValue: a.orderItem.barcodeValue,
        orderId: a.orderItem.orderId
      },
      due: o?.requiredCompletionDate || null,
      customerName: o ? orderDisplayName(o, o.customer, a.orderItem.wearerName) || null : null,
      orderItemId: a.orderItem.id
    });
  });

  const completedRows = recentCompletions.slice(0, 12).map((a) => ({
    assignmentId: a.id,
    stage: a.stage,
    completedAt: a.completedAt,
    item: a.orderItem
      ? {
          _id: a.orderItem.id,
          clothingType: a.orderItem.clothingType,
          barcodeValue: a.orderItem.barcodeValue,
          orderId: a.orderItem.orderId
        }
      : null
  }));

  const queue = splitWorkerQueue({
    assignments: assignedItems,
    openCheckpoints: openNow
  });

  res.json({
    staffId: staff.id,
    name: staff.name,
    activeAssignmentCount: activeCount,
    completedAssignmentCount: completedCount,
    overdueAssignmentCount: overdueItems.length,
    recentCompletions: sMany(recentCompletions),
    averageStageDurationMs: avgStageDurationMs,
    completedCheckpointSample: checkpoints.length,
    assignedItems,
    queue: {
      nowWorking: queue.nowWorking,
      upNext: queue.upNext,
      queued: queue.queued,
      completed: completedRows
    }
  });
});

router.get("/:id", param("id").custom(isRecordId), async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const staff = await prisma.staff.findFirst({
    where: { id: req.params.id, tenantId: DEFAULT_TENANT_ID }
  });
  if (!staff) return res.status(404).json({ message: "Staff not found" });
  res.json(await withSkills(staff));
});

router.post(
  "/",
  requireCapability("staff.write"),
  body("name").trim().notEmpty(),
  body("phone").trim().notEmpty(),
  body("role").isIn(StaffRole),
  body("status").optional().isIn(StaffStatus),
  body("skillLevel").optional().isInt({ min: 1, max: 5 }),
  body("skills").optional().isArray(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { skills, rejected } = normalizeSkillInputs(req.body.skills, req.body.skillLevel || 3);
    if (rejectUnknownSkillStages(res, rejected)) return;
    const staff = await prisma.staff.create({
      data: {
        tenantId: DEFAULT_TENANT_ID,
        name: req.body.name.trim(),
        phone: String(req.body.phone).trim(),
        role: req.body.role,
        status: req.body.status || "AVAILABLE",
        skillLevel: req.body.skillLevel || 3,
        active: true
      }
    });

    if (skills.length) {
      await prisma.staffSkill.createMany({
        data: skills.map((sk) => ({ staffId: staff.id, stage: sk.stage, level: sk.level })),
        skipDuplicates: true
      });
    }

    res.status(201).json(await withSkills(staff));
  }
);

router.patch(
  "/:id",
  requireCapability("staff.write"),
  param("id").custom(isRecordId),
  body("name").optional().trim().notEmpty(),
  body("phone").optional().trim().notEmpty(),
  body("role").optional().isIn(StaffRole),
  body("status").optional().isIn(StaffStatus),
  body("skillLevel").optional().isInt({ min: 1, max: 5 }),
  body("skills").optional().isArray(),
  body("active").optional().isBoolean(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const staff = await prisma.staff.findFirst({
      where: { id: req.params.id, tenantId: DEFAULT_TENANT_ID }
    });
    if (!staff) return res.status(404).json({ message: "Staff not found" });

    const normalizedSkills = Array.isArray(req.body.skills)
      ? normalizeSkillInputs(req.body.skills, req.body.skillLevel || staff.skillLevel || 3)
      : null;
    if (normalizedSkills && rejectUnknownSkillStages(res, normalizedSkills.rejected)) return;

    const data = {};
    if (req.body.name) data.name = req.body.name.trim();
    if (req.body.phone) data.phone = String(req.body.phone).trim();
    if (req.body.role) data.role = req.body.role;
    if (req.body.status) data.status = req.body.status;
    if (req.body.skillLevel !== undefined) data.skillLevel = req.body.skillLevel;
    if (req.body.active !== undefined) data.active = Boolean(req.body.active);

    const updated = await prisma.staff.update({ where: { id: staff.id }, data });

    if (normalizedSkills) {
      const { skills } = normalizedSkills;
      await prisma.staffSkill.deleteMany({ where: { staffId: staff.id } });
      if (skills.length) {
        await prisma.staffSkill.createMany({
          data: skills.map((sk) => ({ staffId: staff.id, stage: sk.stage, level: sk.level })),
          skipDuplicates: true
        });
      }
    }

    res.json(await withSkills(updated));
  }
);

router.post("/:id/deactivate", requireCapability("staff.write"), param("id").custom(isRecordId), async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const staff = await prisma.staff.findFirst({
    where: { id: req.params.id, tenantId: DEFAULT_TENANT_ID }
  });
  if (!staff) return res.status(404).json({ message: "Staff not found" });

  const updated = await prisma.staff.update({
    where: { id: staff.id },
    data: { active: false, status: "OFF_DUTY" }
  });
  res.json(await withSkills(updated));
});

/** A worker added by mistake. One who has done any work is switched off instead. */
router.delete("/:id", requireCapability("staff.write"), param("id").custom(isRecordId), async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ message: "Staff not found" });
  const id = req.params.id;
  const staff = await prisma.staff.findFirst({ where: { id, tenantId: DEFAULT_TENANT_ID } });
  if (!staff) return res.status(404).json({ message: "Staff not found" });
  const [work, jobs, pay] = await Promise.all([
    prisma.stageCheckpoint.count({ where: { OR: [{ checkedInByStaffId: id }, { checkedOutByStaffId: id }] } }),
    prisma.staffAssignment.count({ where: { staffId: id } }),
    prisma.payLine.count({ where: { staffId: id } })
  ]);
  if (work || jobs || pay) {
    return res.status(409).json({ message: "This worker has work on record and cannot be deleted. Switch them off instead." });
  }
  await prisma.staff.delete({ where: { id } });
  res.status(204).send();
});

export default router;
