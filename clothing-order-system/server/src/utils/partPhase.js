import { OFF_SITE_STAGE } from "../constants/production.js";
import { assemblyStage, expandSkipStages, findCheckpoint } from "./productionModel.js";
import { resolveStageSequence } from "./stageSequence.js";

/**
 * A garment made as parts is not always in parts from the start. The leading
 * steps that EVERY part skips are done on the whole garment, under its own
 * label: the shirt is cut and first-sewn off-site as one shirt, and only its
 * wrist and body are split for design and embroidery in the shop.
 *
 *   wholeGarmentStages(["SEWING_CUTTING","DESIGN","EMBROIDERY","FINAL_SEWING",…], shirtParts)
 *     → ["SEWING_CUTTING"]
 *
 * Every garment made in parts is cut whole (its part labels go on the cut
 * pieces), so SEWING_CUTTING is always one; the shirt also goes out whole.
 */
export function wholeGarmentStages(stageSequence = [], parts = []) {
  if (!parts.length) return [];
  const assembleAt = assemblyStage(stageSequence);
  const end = assembleAt ? stageSequence.indexOf(assembleAt) : stageSequence.length;
  const out = [];
  for (const stage of stageSequence.slice(0, end)) {
    if (!parts.every((p) => expandSkipStages(p.skipStages || []).includes(stage))) break;
    out.push(stage);
  }
  return out;
}

/** The step is finished on this row: checked out, or done on a trip that came back. */
export function stepDone(checkpoints = [], stage, stageSequence = []) {
  const cp = findCheckpoint(checkpoints, stage, stageSequence);
  if (cp?.checkedOutAt) return true;
  return checkpoints.some(
    (c) => c.stage === OFF_SITE_STAGE && c.checkedOutAt && (c.coveredStages || []).includes(stage)
  );
}

/** Whole-garment steps the garment still has to finish before its parts can start. */
export function wholeStagesLeft(garmentCheckpoints = [], stageSequence = [], parts = []) {
  return wholeGarmentStages(stageSequence, parts).filter(
    (stage) => !stepDone(garmentCheckpoints, stage, stageSequence)
  );
}

/**
 * The garment was worked on as a whole beyond its whole-garment steps (legacy
 * garments, or assembly already started), so its parts no longer lead.
 */
export function workedAsWhole(garmentCheckpoints = [], wholeStages = []) {
  return garmentCheckpoints.some((c) => {
    if (c.stage === "RECEIVED") return false;
    if (String(c.notes || "").includes("Done on parts")) return false;
    if (wholeStages.includes(c.stage)) return false;
    if (c.stage === OFF_SITE_STAGE) {
      const covered = c.coveredStages || [];
      return !(covered.length && covered.every((s) => wholeStages.includes(s)));
    }
    return true;
  });
}

/**
 * For a part: the whole-garment steps its garment must finish first (empty when
 * it may go ahead). Loads what it needs.
 */
export async function partWaitsFor(client, part) {
  if (part?.itemKind !== "part" || !part.parentItemId) return [];
  const garment = await client.orderItem.findUnique({ where: { id: part.parentItemId } });
  if (!garment) return [];
  const parts = await client.orderItem.findMany({ where: { parentItemId: garment.id } });
  const { stageSequence } = await resolveStageSequence(garment.clothingType, garment.clothingCode, garment.skipStages);
  const cps = await client.stageCheckpoint.findMany({ where: { orderItemId: garment.id } });
  return wholeStagesLeft(cps, stageSequence, parts);
}

/**
 * The garment leaves for a trip that includes its assembly step (the shirt's
 * final sewing off-site): its parts go with it, bundled, and come back joined.
 */
export async function joinPartsForTrip(tx, garment, coveredStages = [], stageSequence = []) {
  if (garment.itemKind === "part") return;
  const assembleAt = assemblyStage(stageSequence);
  if (!assembleAt || !coveredStages.includes(assembleAt)) return;
  const parts = await tx.orderItem.count({ where: { parentItemId: garment.id, assembledAt: null } });
  if (!parts) return;
  const now = new Date();
  await tx.orderItem.updateMany({ where: { parentItemId: garment.id, assembledAt: null }, data: { assembledAt: now } });
  await tx.orderItem.update({ where: { id: garment.id }, data: { assembledAt: now } });
}
