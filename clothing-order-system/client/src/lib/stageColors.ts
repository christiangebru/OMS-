/**
 * One colour per production stage, so a stage looks the same on every page.
 *
 * Rules (so colour never lies):
 *  - Red and amber mean ONLY "late" and "urgent / due soon". No stage uses them.
 *  - Green (emerald) means ONLY "finished / delivered".
 *  - Stage hues run along the route (teal → indigo → fuchsia → sky → lime), so
 *    the colour also hints how far along a garment is.
 *  - Colour is never alone: the stage name is always written next to it.
 *
 * Class strings are written out in full so Tailwind keeps them.
 */
export type StageTone = {
  /** Small solid dot / bar. */
  dot: string;
  /** Soft chip: background + text. */
  chip: string;
  /** Coloured left or top edge. */
  edge: string;
  edgeTop: string;
};

const T = (dot: string, chip: string, edge: string, edgeTop: string): StageTone => ({ dot, chip, edge, edgeTop });

const NEUTRAL = T("bg-slate-400", "bg-slate-100 text-slate-700", "border-l-slate-300", "border-t-slate-300");
const DONE = T("bg-emerald-500", "bg-emerald-50 text-emerald-800", "border-l-emerald-500", "border-t-emerald-500");

const TONES: Record<string, StageTone> = {
  new: NEUTRAL,
  storage: NEUTRAL,
  ready: NEUTRAL,
  RECEIVED: NEUTRAL,
  SEWING_CUTTING: T("bg-teal-600", "bg-teal-50 text-teal-800", "border-l-teal-600", "border-t-teal-600"),
  CUTTING: T("bg-teal-600", "bg-teal-50 text-teal-800", "border-l-teal-600", "border-t-teal-600"),
  SEWING: T("bg-teal-600", "bg-teal-50 text-teal-800", "border-l-teal-600", "border-t-teal-600"),
  DESIGN: T("bg-indigo-500", "bg-indigo-50 text-indigo-800", "border-l-indigo-500", "border-t-indigo-500"),
  EMBROIDERY: T("bg-fuchsia-600", "bg-fuchsia-50 text-fuchsia-800", "border-l-fuchsia-600", "border-t-fuchsia-600"),
  FINAL_SEWING: T("bg-sky-600", "bg-sky-50 text-sky-800", "border-l-sky-600", "border-t-sky-600"),
  FINISHING: T("bg-lime-600", "bg-lime-50 text-lime-800", "border-l-lime-600", "border-t-lime-600"),
  FRINGE_TWISTING: T("bg-violet-500", "bg-violet-50 text-violet-800", "border-l-violet-500", "border-t-violet-500"),
  OFF_SITE: T("bg-stone-500", "bg-stone-100 text-stone-700", "border-l-stone-500", "border-t-stone-500"),
  SHOWROOM: DONE,
  READY: DONE,
  PACKAGING: DONE,
  DELIVERED: DONE,
  done: DONE
};

export function stageTone(stage?: string | null): StageTone {
  return (stage && TONES[stage]) || NEUTRAL;
}
