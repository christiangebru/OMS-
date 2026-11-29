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
  /** Step circle in a route diagram: outline + icon colour. */
  node: string;
};

const T = (dot: string, chip: string, edge: string, edgeTop: string, node: string): StageTone => ({
  dot,
  chip,
  edge,
  edgeTop,
  node
});

const NEUTRAL = T("bg-slate-400", "bg-slate-100 text-slate-700", "border-l-slate-300", "border-t-slate-300", "border-slate-300 text-slate-500");
const DONE = T("bg-emerald-500", "bg-emerald-50 text-emerald-800", "border-l-emerald-500", "border-t-emerald-500", "border-emerald-500 text-emerald-600");

const TONES: Record<string, StageTone> = {
  new: NEUTRAL,
  storage: NEUTRAL,
  ready: NEUTRAL,
  RECEIVED: NEUTRAL,
  SEWING_CUTTING: T("bg-teal-600", "bg-teal-50 text-teal-800", "border-l-teal-600", "border-t-teal-600", "border-teal-600 text-teal-700"),
  CUTTING: T("bg-teal-600", "bg-teal-50 text-teal-800", "border-l-teal-600", "border-t-teal-600", "border-teal-600 text-teal-700"),
  SEWING: T("bg-teal-600", "bg-teal-50 text-teal-800", "border-l-teal-600", "border-t-teal-600", "border-teal-600 text-teal-700"),
  DESIGN: T("bg-indigo-500", "bg-indigo-50 text-indigo-800", "border-l-indigo-500", "border-t-indigo-500", "border-indigo-500 text-indigo-600"),
  EMBROIDERY: T("bg-fuchsia-600", "bg-fuchsia-50 text-fuchsia-800", "border-l-fuchsia-600", "border-t-fuchsia-600", "border-fuchsia-600 text-fuchsia-700"),
  FINAL_SEWING: T("bg-sky-600", "bg-sky-50 text-sky-800", "border-l-sky-600", "border-t-sky-600", "border-sky-600 text-sky-700"),
  FINISHING: T("bg-lime-600", "bg-lime-50 text-lime-800", "border-l-lime-600", "border-t-lime-600", "border-lime-600 text-lime-700"),
  FRINGE_TWISTING: T("bg-violet-500", "bg-violet-50 text-violet-800", "border-l-violet-500", "border-t-violet-500", "border-violet-500 text-violet-600"),
  OFF_SITE: T("bg-stone-500", "bg-stone-100 text-stone-700", "border-l-stone-500", "border-t-stone-500", "border-stone-500 text-stone-600"),
  SHOWROOM: DONE,
  READY: DONE,
  PACKAGING: DONE,
  DELIVERED: DONE,
  done: DONE
};

export function stageTone(stage?: string | null): StageTone {
  return (stage && TONES[stage]) || NEUTRAL;
}
