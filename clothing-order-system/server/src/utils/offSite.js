import { canonicalStage, findCheckpoint, aliasesForStage, routeForCheckpoints } from "./productionModel.js";
import { OFF_SITE_ONLY_STAGES } from "../constants/production.js";
import { shopDate } from "./shopDate.js";

export const OFF_SITE_STAGE = "OFF_SITE";

export function isOffSiteStageName(stage) {
  return canonicalStage(stage) === OFF_SITE_STAGE || stage === OFF_SITE_STAGE;
}

function offSiteSet(offSiteStages = []) {
  return new Set(
    (offSiteStages || []).flatMap((s) => {
      const canon = canonicalStage(s) || s;
      return [s, canon].filter(Boolean);
    })
  );
}

export function stageIsOffSiteWork(stage, offSiteStages = []) {
  if (!stage || isOffSiteStageName(stage)) return false;
  const set = offSiteSet(offSiteStages);
  return set.has(stage) || set.has(canonicalStage(stage));
}

/**
 * Consecutive off-site work stages become one physical trip.
 * Return stage is the next in-shop stage after the window (scan-in on return).
 */
export function offSiteWindows(stageSequence = [], offSiteStages = [], checkpoints = []) {
  const set = offSiteSet(offSiteStages);
  if (!set.size) return [];
  const seq = Array.isArray(stageSequence) ? stageSequence.filter((s) => s !== "RECEIVED") : [];
  const breaks = tripBreaks(checkpoints);
  const windows = [];
  let current = null;
  for (let i = 0; i < seq.length; i += 1) {
    const stage = seq[i];
    const canon = canonicalStage(stage) || stage;
    if (set.has(stage) || set.has(canon)) {
      if (!current) current = { stages: [stage], returnStage: null };
      else current.stages.push(stage);
      // A trip that already happened covered exactly these stages: the
      // garment came back, so a later off-site stage is a new trip.
      if (breaks.has(stage)) {
        current.returnStage = seq[i + 1] || null;
        windows.push(current);
        current = null;
      }
    } else if (current) {
      current.returnStage = stage;
      windows.push(current);
      current = null;
    }
  }
  if (current) {
    windows.push(current);
  }
  return windows;
}

/** Last stage each recorded trip covered (trip boundaries). */
export function tripBreaks(checkpoints = []) {
  const out = new Set();
  for (const c of checkpoints || []) {
    if (isOffSiteStageName(c.stage) && Array.isArray(c.coveredStages) && c.coveredStages.length) {
      out.add(c.coveredStages[c.coveredStages.length - 1]);
    }
  }
  return out;
}

/**
 * Scan sequence with OFF_SITE standing in for each off-site window.
 * In-shop stages that happen off-site are not fake workstations.
 */
export function effectiveScanSequence(stageSequence = [], offSiteStages = [], checkpoints = []) {
  const seq = routeForCheckpoints(
    Array.isArray(stageSequence) ? stageSequence.filter((s) => s !== "RECEIVED") : [],
    checkpoints
  );
  const windows = offSiteWindows(seq, offSiteStages, checkpoints);
  if (!windows.length) return [...seq];
  const covered = new Set(windows.flatMap((w) => w.stages));
  const out = [];
  let windowIdx = 0;
  for (const stage of seq) {
    const win = windows[windowIdx];
    if (win && win.stages[0] === stage) {
      out.push(OFF_SITE_STAGE);
      windowIdx += 1;
      continue;
    }
    if (covered.has(stage)) continue;
    out.push(stage);
  }
  return out;
}

export function openOffSiteCheckpoint(checkpoints = []) {
  return (
    checkpoints.find((c) => isOffSiteStageName(c.stage) && c.checkedInAt && !c.checkedOutAt) || null
  );
}

export function completedOffSiteTrips(checkpoints = []) {
  return checkpoints
    .filter((c) => isOffSiteStageName(c.stage) && c.checkedOutAt)
    .sort((a, b) => new Date(a.checkedOutAt) - new Date(b.checkedOutAt));
}

export function currentOffSiteWindow(checkpoints, stageSequence, offSiteStages) {
  const windows = offSiteWindows(stageSequence, offSiteStages, checkpoints);
  if (!windows.length) return null;
  const open = openOffSiteCheckpoint(checkpoints);
  const done = completedOffSiteTrips(checkpoints).length;
  if (open) return windows[Math.min(done, windows.length - 1)] || null;
  if (done < windows.length) {
    // Next trip not started — only "current" when next expected is OFF_SITE.
    return null;
  }
  return null;
}

export function pendingOffSiteWindow(checkpoints, stageSequence, offSiteStages) {
  const windows = offSiteWindows(stageSequence, offSiteStages, checkpoints);
  const done = completedOffSiteTrips(checkpoints).length;
  if (openOffSiteCheckpoint(checkpoints)) return windows[Math.min(done, windows.length - 1)] || null;
  return windows[done] || null;
}

/**
 * Current physical location. Open OFF_SITE checkpoint ⇒ off-site, not a fake in-shop stage.
 */
export function garmentLocation(checkpoints = []) {
  if (openOffSiteCheckpoint(checkpoints)) return "off_site";
  return "in_shop";
}

export function locationLabel(checkpoints, nextStage) {
  if (garmentLocation(checkpoints) === "off_site") return "Off-site";
  if (nextStage === OFF_SITE_STAGE) return "In shop — ready to send off-site";
  return null;
}

/**
 * Next scan target, treating off-site as a real location between in-shop stages.
 */
export function nextExpectedStageWithOffSite(checkpoints, stageSequence, offSiteStages = []) {
  const seq = effectiveScanSequence(stageSequence, offSiteStages, checkpoints);
  if (openOffSiteCheckpoint(checkpoints)) return OFF_SITE_STAGE;

  let tripIdx = 0;
  const trips = completedOffSiteTrips(checkpoints);

  for (const stage of seq) {
    if (stage === OFF_SITE_STAGE) {
      const trip = trips[tripIdx];
      tripIdx += 1;
      if (!trip) return OFF_SITE_STAGE;
      continue;
    }
    const cp = findCheckpoint(checkpoints, stage, stageSequence);
    if (!cp) return stage;
    if (!cp.checkedOutAt) return stage;
  }
  return seq[seq.length - 1] || "SHOWROOM";
}

export function deriveCurrentStageWithOffSite(checkpoints, stageSequence, offSiteStages = []) {
  const open = checkpoints.find((c) => c.checkedInAt && !c.checkedOutAt);
  if (open) {
    if (isOffSiteStageName(open.stage)) return OFF_SITE_STAGE;
    return open.stage;
  }
  const closedInShop = checkpoints
    .filter((c) => c.checkedOutAt && !isOffSiteStageName(c.stage))
    .sort((a, b) => new Date(b.checkedOutAt) - new Date(a.checkedOutAt));
  if (closedInShop.length) return closedInShop[0].stage;
  return null;
}

/**
 * Prior stages on the effective sequence that must be complete before check-in.
 */
export function priorEffectiveStagesComplete(checkpoints, targetStage, stageSequence, offSiteStages = []) {
  const seq = effectiveScanSequence(stageSequence, offSiteStages, checkpoints);
  const resolved =
    seq.includes(targetStage) || targetStage === OFF_SITE_STAGE
      ? targetStage
      : seq.find((s) => aliasesForStage(s).includes(targetStage)) || targetStage;
  const idx = seq.indexOf(resolved);
  if (idx <= 0) return { ok: true, resolved };

  let tripIdx = 0;
  const trips = completedOffSiteTrips(checkpoints);
  for (let i = 0; i < idx; i += 1) {
    const prior = seq[i];
    if (prior === OFF_SITE_STAGE) {
      const trip = trips[tripIdx];
      const open = openOffSiteCheckpoint(checkpoints);
      const thisTripOpen = Boolean(open) && tripIdx === trips.length;
      if (!trip && !thisTripOpen) {
        return {
          ok: false,
          resolved,
          message: `Cannot check in to ${targetStage}: garment must return from off-site first.`
        };
      }
      tripIdx += 1;
      continue;
    }
    const cp = findCheckpoint(checkpoints, prior, stageSequence);
    if (!cp?.checkedOutAt) {
      return {
        ok: false,
        resolved,
        message: `Cannot check in to ${targetStage}: prior stage ${prior} is not complete. Complete prior stages or use admin override.`
      };
    }
  }
  return { ok: true, resolved };
}

/**
 * Off-site route for one garment. The clothing type's offSiteStages are only a
 * default: once the manager changes a garment's route (offSiteRouteCustom),
 * the garment's own list wins, even when empty (= all in shop).
 */
export function itemOffSiteStages(item, typeOffSiteStages = []) {
  let list;
  if (item?.offSiteRouteCustom) list = [...(item.offSiteStages || [])];
  else if (item?.offSiteStages?.length) list = [...item.offSiteStages];
  else list = [...(typeOffSiteStages || [])];
  // Off-site-only steps on this type's route (fringe twisting) can never be
  // moved in-shop, whatever the garment's custom route says.
  for (const st of OFF_SITE_ONLY_STAGES) {
    if ((typeOffSiteStages || []).includes(st) && !list.includes(st)) list.push(st);
  }
  return list;
}

/** Public summary of an off-site trip checkpoint (who has it, until when). */
export function offSiteTripSummary(cp) {
  if (!cp) return null;
  return {
    checkpointId: cp.id,
    sentAt: cp.checkedInAt,
    returnedAt: cp.checkedOutAt || null,
    handlerName: cp.offSiteHandlerName || "",
    handlerPhone: cp.offSiteHandlerPhone || "",
    makerId: cp.offSiteMakerId || null,
    expectedReturnAt: cp.expectedReturnAt || null,
    coveredStages: cp.coveredStages || [],
    // Late from the day after it was due back, by the workshop's calendar.
    overdue: Boolean(!cp.checkedOutAt && cp.expectedReturnAt && shopDate(cp.expectedReturnAt) < shopDate())
  };
}

const NON_WORK_STAGES = new Set(["RECEIVED", "SHOWROOM", "READY", "PACKAGING", "DELIVERED"]);

/**
 * Made entirely by an outside maker: every work stage of the route is off-site
 * (e.g. the trouser). It is sent by message, never scanned out, and gets its
 * label when it comes back.
 */
/**
 * The first work step happens off-site (trouser, shirt, netela kuchet): the
 * garment goes straight out to the maker, so it has no "Received" scan.
 */
export function startsOffSite(stageSequence = [], offSiteStages = []) {
  const off = new Set(offSiteStages || []);
  const first = (stageSequence || []).find((s) => !NON_WORK_STAGES.has(canonicalStage(s) || s));
  return Boolean(first) && off.has(first);
}

export function isOutsourcedRoute(stageSequence = [], offSiteStages = []) {
  const off = new Set(offSiteStages || []);
  const work = (stageSequence || []).filter((s) => !NON_WORK_STAGES.has(canonicalStage(s) || s));
  return work.length > 0 && work.every((s) => off.has(s));
}

const MEASURE_LABELS = [
  ["waist", "Waist"],
  ["inseam", "Trouser height"],
  ["vest", "Hip"],
  ["thigh", "Thigh"],
  ["rise", "Patlet"],
  ["hem", "Veil"],
  ["height", "Length"],
  ["bodiceLength", "Length (shoulder to waist)"],
  ["skirtLength", "Length (waist to foot)"],
  ["chest", "Chest"],
  ["breast", "Breast"],
  ["neck", "Neck"],
  ["shoulder", "Shoulder"],
  ["armhole", "Armhole"],
  ["arm", "Arm length"],
  ["bicep", "Upper arm"],
  ["wrist", "Wrist"]
];

function shortDate(d) {
  if (!d) return "";
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/**
 * Text sent to an outside maker by Telegram/WhatsApp/SMS. The code comes first
 * so the maker can write it on the garment and it can be matched on return.
 */
const WORK_LABELS = {
  SEWING_CUTTING: "Sewing & cutting",
  DESIGN: "Design",
  EMBROIDERY: "Embroidery",
  FINAL_SEWING: "Final sewing",
  FINISHING: "Finishing",
  FRINGE_TWISTING: "Fringe twisting (kuchet)"
};

export function buildMakerMessage({
  code,
  customerName,
  clothingType,
  measurements,
  notes,
  neededBy,
  work = [],
  hasLabel = false,
  design = null,
  pictures = []
}) {
  const m = measurements && typeof measurements === "object" ? measurements : {};
  // Bust and chest hold the same number for a woman's garment: show it once, as Bust.
  const sizes = MEASURE_LABELS.filter(([k]) => m[k] != null && String(m[k]).trim() !== "")
    .filter(([k]) => !(k === "chest" && m.breast && String(m.breast).trim() === String(m.chest).trim()))
    .map(([k, label]) => `${label} ${String(m[k]).trim()}`)
    .join(" · ");
  const hasMeasurements = Object.keys(m).some((k) => k !== "gender" && String(m[k] ?? "").trim() !== "");
  const workLine = work.length ? `Work: ${work.map((st) => WORK_LABELS[st] || st).join(", ")}` : "";
  // How it should look: fabric, colour, neck, sleeve (shirt cutting needs these).
  const d = design && typeof design === "object" ? design : {};
  const designLine = [
    d.length && `Length: ${d.length === "full" ? "Full length" : d.length === "short" ? "Short" : d.length}`,
    d.fabric && `Fabric: ${d.fabric}${d.ownFabric ? " (customer's own)" : ""}`,
    d.color && `Colour: ${d.color}`,
    d.innerFabricColor && `Inner fabric: ${d.innerFabricColor}`,
    d.tiletColor && `Tilet colour: ${d.tiletColor}`,
    d.tiletPattern && `Tilet pattern: ${d.tiletPattern}`,
    d.neckType && `Neck style: ${d.neckType}`,
    d.handType && `Sleeve style: ${d.handType}`
  ]
    .filter(Boolean)
    .join(" · ");
  const pictureLines = (pictures || []).filter(Boolean).length
    ? ["Design pictures:", ...pictures.filter(Boolean)].join("\n")
    : "";
  return [
    `${code} · ${customerName || "Customer"} · ${clothingType}`,
    workLine,
    designLine,
    sizes || (hasMeasurements ? "Sizes: see order" : ""),
    notes ? `Notes: ${String(notes).trim()}` : "",
    pictureLines,
    neededBy ? `Needed by: ${shortDate(neededBy)}` : "",
    // Made in the shop (netela for kuchet, cut pieces): it already carries its
    // label. Only a garment made outside needs the code written on it.
    hasLabel ? "" : `Please write ${code} on the garment.`
  ]
    .filter(Boolean)
    .join("\n");
}
