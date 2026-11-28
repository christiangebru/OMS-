import { prisma } from "../db/prisma.js";
import { nextExpectedStage } from "./stageSequence.js";
import { autoPlan, plannedWorker } from "./workerPlan.js";
import { workerPile } from "./workerPile.js";
import {
  OFF_SITE_STAGE,
  currentOffSiteWindow,
  isOutsourcedRoute,
  openOffSiteCheckpoint,
  pendingOffSiteWindow
} from "./offSite.js";
import {
  assemblyStage,
  expandSkipStages,
  isGarmentCompleteStage,
  isPartReadyForAssembly
} from "./productionModel.js";
import { CANONICAL_WORKSTATION_STAGES, canonicalStage } from "../constants/production.js";

export const RECEIVED_STAGE = "RECEIVED";

const isWorkstation = (stage) => CANONICAL_WORKSTATION_STAGES.includes(canonicalStage(stage));

function brief(staff) {
  return staff ? { _id: staff.id, name: staff.name, status: staff.status } : null;
}

/**
 * The ONE thing the manager most likely does with this garment now, so the
 * scanner can put it on a single button:
 *   receive  — first scan: it arrived at the manager (then goes to storage)
 *   start    — nothing open: give it to the next station's worker
 *   transfer — open at a station: done there → straight to the next one
 *   send     — next step is an off-site trip
 *   back     — away now: it came back → straight to the next station
 *   parts    — made as parts that are not ready yet: scan the part labels
 *   none     — finished (showroom) or nothing to do
 */
export async function buildNextMove({ item, checkpoints, stageSequence, offSiteStages }) {
  const work = checkpoints.filter((c) => c.stage !== RECEIVED_STAGE);
  const received = checkpoints.some((c) => c.stage === RECEIVED_STAGE);
  const open = work.find((c) => c.checkedInAt && !c.checkedOutAt);
  const away = openOffSiteCheckpoint(work);
  const outsourced = isOutsourcedRoute(stageSequence, offSiteStages);

  let kind = "none";
  let fromStage = open?.stage || null;
  let toStage = null;

  if (away) {
    kind = "back";
    toStage = currentOffSiteWindow(work, stageSequence, offSiteStages)?.returnStage || null;
    // Coming back finished (trouser, tilet netela): straight to the showroom.
    if (!toStage) toStage = stageSequence[stageSequence.length - 1] || "SHOWROOM";
  } else if (open) {
    if (isGarmentCompleteStage(open.stage)) {
      kind = "none";
    } else {
      // What comes after this station once it is checked out.
      const simulated = work.map((c) => (c.id === open.id ? { ...c, checkedOutAt: new Date() } : c));
      toStage = nextExpectedStage(simulated, stageSequence, offSiteStages);
      kind = "transfer";
    }
  } else {
    const next = nextExpectedStage(work, stageSequence, offSiteStages);
    const done = work.some((c) => c.checkedOutAt && isGarmentCompleteStage(c.stage)) ||
      work.some((c) => isGarmentCompleteStage(c.stage));
    if (done) kind = "none";
    else if (!work.length && !received && !outsourced) {
      kind = "receive";
      toStage = next;
    } else {
      kind = next === OFF_SITE_STAGE ? "send" : "start";
      toStage = next;
    }
  }

  // A part's own route ends before assembly: from there the whole garment
  // moves, so a finished part goes back to the manager to wait for the others.
  let partDone = false;
  const assembleAtForPart = item.itemKind === "part" ? assemblyStage(stageSequence) : null;
  if (
    assembleAtForPart &&
    toStage &&
    toStage !== OFF_SITE_STAGE &&
    stageSequence.indexOf(toStage) >= stageSequence.indexOf(assembleAtForPart)
  ) {
    toStage = null;
    partDone = true;
    if (kind !== "transfer" && kind !== "back") kind = "none";
  }

  // A garment made as separate parts: until they are ready, the parts move, not it.
  let parts = null;
  if (item.itemKind !== "part" && (kind === "start" || kind === "receive")) {
    const rows = await prisma.orderItem.findMany({ where: { parentItemId: item.id, assembledAt: null } });
    if (rows.length) {
      const cps = await prisma.stageCheckpoint.findMany({ where: { orderItemId: { in: rows.map((r) => r.id) } } });
      const ready = rows.filter((r) =>
        isPartReadyForAssembly(
          cps.filter((c) => c.orderItemId === r.id),
          stageSequence.filter((s) => !expandSkipStages(r.skipStages).includes(s))
        )
      ).length;
      parts = { total: rows.length, ready, codes: rows.map((r) => r.partCode).filter(Boolean) };
      const assembleAt = assemblyStage(stageSequence);
      if (kind === "start") {
        if (ready === rows.length && assembleAt) toStage = assembleAt;
        else kind = "parts";
      }
    }
  }

  const toOffSite = toStage === OFF_SITE_STAGE;
  const needsWorker = Boolean(toStage) && !toOffSite && isWorkstation(toStage);
  const offSiteFor =
    toOffSite
      ? (pendingOffSiteWindow(
          open ? work.map((c) => (c.id === open.id ? { ...c, checkedOutAt: new Date() } : c)) : work,
          stageSequence,
          offSiteStages
        )?.stages || [])
      : [];

  // Who takes it next: the worker planned for that step. A step with no one
  // planned yet is planned now (automatically), so the scanner never asks.
  let worker = null;
  const suggested = false;
  if (needsWorker && ["start", "transfer", "back"].includes(kind)) {
    let planned = await plannedWorker(item.id, toStage, stageSequence);
    if (!planned) {
      try {
        await autoPlan([item.id]);
        planned = await plannedWorker(item.id, toStage, stageSequence);
      } catch {
        planned = null;
      }
    }
    worker = brief(planned);
    if (worker) {
      // Busy with another garment? Then this one goes on their pile.
      const held = await workerPile(worker._id);
      worker.busy = held.working.some((c) => c.orderItemId !== item.id);
      worker.pile = held.pile.filter((c) => c.orderItemId !== item.id).length;
    }
  }

  // At a worker but not started: it waits in their pile.
  let holder = null;
  if (open && open.checkedInByStaffId && open.stage !== OFF_SITE_STAGE) {
    const st = await prisma.staff.findUnique({ where: { id: open.checkedInByStaffId } });
    const held = await workerPile(open.checkedInByStaffId);
    const pos = held.pile.findIndex((c) => c.id === open.id);
    holder = {
      _id: open.checkedInByStaffId,
      name: st?.name || "",
      started: Boolean(open.startedAt),
      pilePosition: pos >= 0 ? pos + 1 : null,
      workingOn: open.startedAt ? null : held.working[0]?.orderItem?.clothingType || null
    };
  }

  // First scan: it only arrives at the manager. Nothing about the next step.
  if (kind === "receive") {
    return {
      kind,
      received,
      fromStage: null,
      toStage: null,
      toOffSite: false,
      offSiteFor: [],
      needsWorker: false,
      worker: null,
      suggested: false,
      holder: null,
      partDone: false,
      parts
    };
  }

  return {
    kind,
    received,
    fromStage,
    toStage,
    toOffSite,
    offSiteFor,
    needsWorker,
    worker,
    suggested,
    holder,
    partDone,
    parts
  };
}
