import clsx from "clsx";
import { stageTone } from "@/lib/stageColors";
import { stageLabel } from "@/lib/format";

/** A stage name with its colour dot — the same look on every page. */
export function StageChip({ stage, label, className }: { stage?: string | null; label?: string; className?: string }) {
  const tone = stageTone(stage);
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold",
        tone.chip,
        className
      )}
    >
      <span aria-hidden className={clsx("h-1.5 w-1.5 rounded-full", tone.dot)} />
      {label || (stage ? stageLabel(stage) : "Not started")}
    </span>
  );
}

/** Due-date pill: red when late, amber within 2 days, plain otherwise. */
export function DuePill({ days, overdue, text }: { days: number | null | undefined; overdue?: boolean; text: string }) {
  const tone = overdue ? "red" : days != null && days <= 2 ? "amber" : "plain";
  return (
    <span
      className={clsx(
        "shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold tabular",
        tone === "red" ? "bg-red-100 text-red-800" : tone === "amber" ? "bg-amber-100 text-amber-900" : "bg-canvas text-ink-muted"
      )}
    >
      {text}
    </span>
  );
}
