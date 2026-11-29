import { prisma } from "../db/prisma.js";
import { DEFAULT_TENANT_ID } from "../config/tenant.js";
import { ASSIGNMENT_WEIGHTS } from "../config/assignmentWeights.js";
import { CANONICAL_WORKSTATION_STAGES, canonicalStage, skillStageVariants } from "../constants/production.js";
import { resolveStageSequence } from "./stageSequence.js";
import { isOffSiteStageName, itemOffSiteStages } from "./offSite.js";
import { assemblyStage, findCheckpoint, routeForCheckpoints, stepStageNames } from "./productionModel.js";
import { wholeGarmentStages, workedAsWhole } from "./partPhase.js";

/**
 * The worker plan: who does each in-shop step of a garment, decided once
 * (automatically) and used everywhere — scanner, Assign, garment page.
 *
 * It is stored as open StaffAssignment rows, one per row that does the step:
 *   - a garment made in parts: steps before assembly live on each part that
 *     goes through them, steps from assembly on live on the garment;
 *   - any other garment: every step lives on the garment.
 * Scanning a worker in for a step upserts the same row, and scanning out
 * closes it, so the plan and the floor never disagree.
 */

const isWorkstation = (stage) => CANONICAL_WORKSTATION_STAGES.includes(canonicalStage(stage));

function staffBrief(st) {
  return st ? { _id: st.id, name: st.name, status: st.status } : null;
}

/** Load a garment and its unjoined parts (from the garment or any part). */
export async function loadFamily(itemOrId, client = prisma) {
  let item = typeof itemOrId === "string" ? await client.orderItem.findUnique({ where: { id: itemOrId } }) : itemOrId;
  if (!item) return null;
  if (item.itemKind === "part" && item.parentItemId) {
    const parent = await client.orderItem.findUnique({ where: { id: item.parentItemId } });
    if (parent) item = parent;
  }
  const allParts = await client.orderItem.findMany({ where: { parentItemId: item.id } });
  const parts = allParts.filter((p) => !p.assembledAt);
  const ids = [item.id, ...parts.map((p) => p.id)];
  const [cps, assignments, order] = await Promise.all([
    // Joined parts' scans too: who embroidered them stays on the record.
    client.stageCheckpoint.findMany({ where: { orderItemId: { in: [item.id, ...allParts.map((p) => p.id)] } } }),
    client.staffAssignment.findMany({ where: { orderItemId: { in: ids }, completedAt: null }, include: { staff: true } }),
    client.order.findUnique({ where: { id: item.order } })
  ]);
  const info = new Map();
  for (const row of [item, ...parts]) {
    const seq = await resolveStageSequence(row.clothingType, row.clothingCode, row.skipStages);
    const rowCps = cps.filter((c) => c.orderItemId === row.id);
    info.set(row.id, {
      item: row,
      route: routeForCheckpoints(seq.stageSequence, rowCps),
      off: itemOffSiteStages(row, seq.offSiteStages),
      cps: rowCps
    });
  }
  const staffIds = [...new Set(cps.map((c) => c.checkedInByStaffId).filter(Boolean))];
  const staff = staffIds.length ? await client.staff.findMany({ where: { id: { in: staffIds } } }) : [];
  const staffById = new Map([...staff, ...assignments.map((a) => a.staff).filter(Boolean)].map((s) => [s.id, s]));
  return {
    garment: item,
    parts,
    order,
    info,
    assignments,
    staffById,
    doneBy: workersByStage(cps, staffById)
  };
}

/**
 * Who did each step, from the scans (stage → staff ids, in scan order). Kept
 * for good: closed, delivered and joined-part steps still name their worker.
 */
export function workersByStage(checkpoints = [], staffById = new Map()) {
  const out = new Map();
  const sorted = [...checkpoints].sort((a, b) => new Date(a.checkedInAt) - new Date(b.checkedInAt));
  for (const c of sorted) {
    if (!c.checkedInByStaffId || !staffById.get(c.checkedInByStaffId)) continue;
    const stage = canonicalStage(c.stage) || c.stage;
    if (!out.has(stage)) out.set(stage, []);
    if (!out.get(stage).includes(c.checkedInByStaffId)) out.get(stage).push(c.checkedInByStaffId);
  }
  return out;
}

/** stage → "Name" or "Name, Name" (for timelines). */
export function workerNamesByStage(checkpoints = [], staffById = new Map()) {
  const ids = workersByStage(checkpoints, staffById);
  return new Map([...ids].map(([stage, list]) => [stage, list.map((id) => staffById.get(id).name).join(", ")]));
}

/** Who did a step of a garment (and its parts, joined or not), from the scans. */
export async function doneByNames(item, client = prisma) {
  const garmentId = item.itemKind === "part" && item.parentItemId ? item.parentItemId : item.id;
  const rows = await client.orderItem.findMany({
    where: item.itemKind === "part" ? { id: item.id } : { OR: [{ id: garmentId }, { parentItemId: garmentId }] },
    select: { id: true }
  });
  const ids = item.itemKind === "part" ? [item.id, garmentId] : rows.map((r) => r.id);
  const cps = await client.stageCheckpoint.findMany({ where: { orderItemId: { in: ids } } });
  // A part shows its own scans; the garment's only fill steps the part has none for.
  const own = cps.filter((c) => c.orderItemId === item.id);
  const others = cps.filter((c) => c.orderItemId !== item.id);
  const staffIds = [...new Set(cps.map((c) => c.checkedInByStaffId).filter(Boolean))];
  const staff = staffIds.length ? await client.staff.findMany({ where: { id: { in: staffIds } } }) : [];
  const byId = new Map(staff.map((s) => [s.id, s]));
  const names = workerNamesByStage(own, byId);
  if (item.itemKind !== "part") return workerNamesByStage(cps, byId);
  for (const [stage, name] of workerNamesByStage(others, byId)) if (!names.has(stage)) names.set(stage, name);
  return names;
}

/** Is `stage` done / open on one row? Off-site steps count via the trip that covered them. */
function rowStepState(info, stage) {
  const { route, cps, off } = info;
  const later = route.slice(route.indexOf(stage) + 1);
  const laterTouched = cps.some(
    (c) =>
      c.stage !== "RECEIVED" &&
      (later.some((s) => stepStageNames(s, route).includes(c.stage)) ||
        (Array.isArray(c.coveredStages) && c.coveredStages.some((s) => later.includes(s))))
  );
  if (off.includes(stage)) {
    const trips = cps.filter((c) => isOffSiteStageName(c.stage) && (c.coveredStages || []).includes(stage));
    if (trips.some((c) => !c.checkedOutAt)) return { state: "now", cp: null };
    if (trips.length || laterTouched) return { state: "done", cp: null };
    return { state: "todo", cp: null };
  }
  const cp = findCheckpoint(cps, stage, route);
  if (cp && !cp.checkedOutAt) return { state: "now", cp };
  if (cp || laterTouched) return { state: "done", cp };
  return { state: "todo", cp: null };
}

/**
 * The garment's steps, in order, with who does (did) each one.
 * state: done | now | next | later. Off-site steps have no worker.
 */
export function planSteps(fam) {
  const g = fam.info.get(fam.garment.id);
  // A garment worked on as a whole (legacy) does not use its parts.
  // Steps every part skips (the shirt's cutting) are done on the whole garment.
  const whole = wholeGarmentStages(g.route, fam.parts.map((p) => fam.info.get(p.id)?.item || p));
  const gWorked = workedAsWhole(g.cps, whole);
  const parts = gWorked ? [] : fam.parts;
  const assembleAt = parts.length ? assemblyStage(g.route) : null;
  const splitAt = assembleAt ? g.route.indexOf(assembleAt) : -1;

  const steps = [];
  for (const stage of g.route) {
    const onParts = splitAt >= 0 && g.route.indexOf(stage) < splitAt && !whole.includes(stage);
    const targets = onParts ? parts.filter((p) => fam.info.get(p.id).route.includes(stage)) : [fam.garment];
    if (!targets.length) continue;
    const offSite = targets.every((t) => fam.info.get(t.id).off.includes(stage));
    if (!offSite && !isWorkstation(stage)) continue;

    const states = targets.map((t) => ({ t, ...rowStepState(fam.info.get(t.id), stage) }));
    let state = "later";
    if (states.every((x) => x.state === "done")) state = "done";
    else if (states.some((x) => x.state !== "todo")) state = "now";

    let staff = null;
    let mixed = false;
    if (!offSite) {
      if (state === "done" || state === "now") {
        const ids = states.map((x) => x.cp?.checkedInByStaffId).filter(Boolean);
        staff = staffBrief(fam.staffById.get(ids[ids.length - 1]));
        mixed = new Set(ids).size > 1;
      }
      if (state === "done" && !staff) {
        // Done on parts that are now joined, or before a re-route: from the scans.
        const ids = fam.doneBy?.get(canonicalStage(stage) || stage) || [];
        staff = staffBrief(fam.staffById.get(ids[ids.length - 1]));
        mixed = ids.length > 1;
      }
      if (state !== "done") {
        const open = fam.assignments.filter(
          (a) => targets.some((t) => t.id === a.orderItemId) && stepStageNames(stage, g.route).includes(a.stage)
        );
        const ids = [...new Set(open.map((a) => a.staffId))];
        if (!staff && ids.length) staff = staffBrief(fam.staffById.get(ids[0]) || open[0].staff);
        if (ids.length > 1) mixed = true;
      }
    }
    steps.push({
      stage,
      state,
      // Given to the worker but waiting in their pile.
      waiting: state === "now" && states.some((x) => x.cp && !x.cp.checkedOutAt && !x.cp.startedAt),
      offSite,
      staff,
      mixed,
      partCodes: onParts ? targets.map((t) => t.partCode).filter(Boolean) : [],
      // Rows that still need the step (planning writes to these).
      _todo: states.filter((x) => x.state === "todo").map((x) => x.t.id)
    });
  }
  const first = steps.find((s) => s.state === "later");
  if (first) first.state = "next";
  return steps;
}

export function publicSteps(steps) {
  return steps.map(({ _todo, ...rest }) => rest);
}

/** Write one step of the plan (all rows that still need it). */
export async function setPlanStep(tx, fam, stage, staffId) {
  const step = planSteps(fam).find((s) => s.stage === stage);
  if (!step || step.offSite) {
    throw Object.assign(new Error(`${stage} is not an in-shop step of this garment.`), { status: 400 });
  }
  if (!step._todo.length) {
    throw Object.assign(new Error(`${stage} has already started — scan the garment to change who has it.`), {
      status: 400
    });
  }
  for (const orderItemId of step._todo) {
    await upsertAssignment(tx, { staffId, orderItemId, stage });
  }
  return step._todo.length;
}

export async function upsertAssignment(tx, { staffId, orderItemId, stage, suggestedStaffId, followedSuggestion }) {
  // Handing a step to someone else closes the old row as reassigned, not as finished work.
  const now = new Date();
  await tx.staffAssignment.updateMany({
    where: { orderItemId, stage, completedAt: null, staffId: { not: staffId } },
    data: { completedAt: now, reassignedAt: now }
  });
  const existing = await tx.staffAssignment.findFirst({
    where: { orderItemId, stage, staffId, completedAt: null }
  });
  if (existing) return existing;
  const activeForStaff = await tx.staffAssignment.count({ where: { staffId, completedAt: null } });
  return tx.staffAssignment.create({
    data: {
      staffId,
      orderItemId,
      stage,
      assignedAt: now,
      completedAt: null,
      suggestedStaffId: suggestedStaffId || null,
      followedSuggestion: Boolean(followedSuggestion),
      queuePosition: activeForStaff
    }
  });
}

/** Skilled, on-duty workers and their current load, loaded once per planning run. */
async function loadPicker(client) {
  const staff = await client.staff.findMany({
    where: { tenantId: DEFAULT_TENANT_ID, active: true, status: { not: "OFF_DUTY" } },
    include: { skills: true }
  });
  const counts = staff.length
    ? await client.staffAssignment.groupBy({
        by: ["staffId"],
        where: { staffId: { in: staff.map((s) => s.id) }, completedAt: null },
        _count: { _all: true }
      })
    : [];
  const load = new Map(counts.map((r) => [r.staffId, r._count._all]));
  return { staff, load };
}

/**
 * Best worker for a step: same score as the suggestion ranking (skill match
 * for this garment's difficulty, and fewest open jobs). Due date and priority
 * weigh the same for every worker, so they do not change the pick.
 */
function pick(picker, stage, difficulty) {
  const variants = skillStageVariants(stage);
  const w = ASSIGNMENT_WEIGHTS;
  let best = null;
  for (const st of picker.staff) {
    const skills = st.skills.filter((sk) => variants.includes(sk.stage));
    if (!skills.length) continue;
    const level = Math.max(...skills.map((sk) => sk.level || st.skillLevel || 3));
    const skill = Math.max(0, Math.min(1, 1 - Math.abs((Number(difficulty) || 3) - level) / 4));
    const avail = 1 / (1 + (picker.load.get(st.id) || 0));
    const score = w.skillMatch * skill + w.availability * avail;
    if (!best || score > best.score + 1e-9) best = { st, score };
  }
  return best?.st || null;
}

/**
 * Fill every step of these garments that has no worker yet. Steps nobody has
 * the skill for stay empty (and show as such). Returns how many steps were filled.
 */
export async function autoPlan(itemIds = [], client = prisma) {
  const picker = await loadPicker(client);
  if (!picker.staff.length) return 0;
  const seen = new Set();
  let filled = 0;
  for (const id of itemIds) {
    const fam = await loadFamily(id, client);
    if (!fam || seen.has(fam.garment.id)) continue;
    seen.add(fam.garment.id);
    for (const step of planSteps(fam)) {
      if (step.offSite || step.staff || step.state === "done" || !step._todo.length) continue;
      const st = pick(picker, step.stage, fam.garment.difficultyLevel);
      if (!st) continue;
      await client.$transaction(async (tx) => {
        for (const orderItemId of step._todo) {
          await upsertAssignment(tx, {
            staffId: st.id,
            orderItemId,
            stage: step.stage,
            suggestedStaffId: st.id,
            followedSuggestion: true
          });
        }
      });
      picker.load.set(st.id, (picker.load.get(st.id) || 0) + 1);
      filled += 1;
    }
  }
  return filled;
}

/** Garments still in production (top level), for "plan everything". */
export async function activeGarmentIds(client = prisma) {
  const rows = await client.orderItem.findMany({
    where: {
      parentItemId: null,
      orderRel: { tenantId: DEFAULT_TENANT_ID, productionStatus: { notIn: ["delivered", "ready_for_pickup", "ready_to_pack", "completed"] } }
    },
    select: { id: true }
  });
  return rows.map((r) => r.id);
}

/** Planned worker for one row's step (the row itself, e.g. a part or the garment). */
export async function plannedWorker(itemId, stage, stageSequence, client = prisma) {
  const rows = await client.staffAssignment.findMany({
    where: { orderItemId: itemId, completedAt: null, stage: { in: stepStageNames(stage, stageSequence) } },
    include: { staff: true },
    orderBy: { assignedAt: "desc" }
  });
  return rows.find((r) => r.staff)?.staff || null;
}

/** Plan every garment of an order (after it is created or edited). Never throws. */
export async function autoPlanOrder(orderDbId) {
  try {
    const rows = await prisma.orderItem.findMany({ where: { order: orderDbId, parentItemId: null }, select: { id: true } });
    return await autoPlan(rows.map((r) => r.id));
  } catch (e) {
    console.error("[plan] auto-plan for order failed", e);
    return 0;
  }
}
