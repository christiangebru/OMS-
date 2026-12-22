import clsx from "clsx";
import { stageLabel } from "@/lib/format";
import { shortStage } from "@/components/StepDiagram";
import { StageIcon } from "@/components/StageIcon";

/** The garment's path: a drawing per step, filled up to where it is now. Always fits the width. */
export function StageStrip({ stages, current, compact = false }: { stages: string[]; current?: string | null; compact?: boolean }) {
  const idx = Math.max(0, stages.findIndex((s) => s === current));
  return (
    <ol className="flex items-start py-1">
      {stages.map((stage, i) => {
        const done = i < idx;
        const here = i === idx;
        return (
          <li key={stage} aria-current={here ? "step" : undefined} title={stageLabel(stage)} className="relative flex min-w-0 flex-1 flex-col items-center text-center">
            {i > 0 && (
              <span aria-hidden className={clsx("absolute right-1/2 h-0.5 w-full bg-line", compact ? "top-[15px]" : "top-[17px]")}>
                {i <= idx && <span className="grow-x block h-full bg-accent" style={{ animationDelay: `${i * 90}ms` }} />}
              </span>
            )}
            <span
              className={clsx(
                "relative z-10 flex items-center justify-center rounded-full",
                compact ? "h-8 w-8" : "h-9 w-9",
                here ? "halo bg-accent text-white" : done ? "bg-accent-soft text-accent" : "border border-line bg-surface text-ink-faint"
              )}
            >
              <StageIcon stage={stage} className={compact ? "h-4 w-4" : "h-[18px] w-[18px]"} />
            </span>
            <span
              className={clsx(
                "mt-1.5 text-[11px] leading-tight",
                here ? "whitespace-nowrap font-semibold text-ink" : "text-ink-muted max-sm:sr-only"
              )}
            >
              {shortStage(stage)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
