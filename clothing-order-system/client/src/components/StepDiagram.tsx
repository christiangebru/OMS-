import { Fragment } from "react";
import clsx from "clsx";
import type { PlanStep, Staff } from "@/lib/types";
import { stageLabel } from "@/lib/format";
import { canDo } from "@/lib/boardGroups";
import { partName } from "@/lib/labels";
import { StageIcon } from "@/components/StageIcon";

/** Short step names for the small diagram. */
const SHORT: Record<string, string> = {
  SEWING_CUTTING: "Cutting",
  DESIGN: "Design",
  EMBROIDERY: "Embroidery",
  FINAL_SEWING: "Final sewing",
  FINISHING: "Finishing",
  FRINGE_TWISTING: "Kuchet",
  SHOWROOM: "Showroom"
};
export const shortStage = (stage: string) => SHORT[stage] || stageLabel(stage);

/** A step whose worker can still be changed (not started, in the shop). */
export const canChange = (step: PlanStep) => !step.offSite && (step.state === "next" || step.state === "later");

/**
 * A garment's route as a calm picture: one symbol per step (scissors, pencil,
 * needle, iron…) joined by a thin line, the worker's name underneath. Colour
 * is kept for meaning only:
 *   done   → faded, with a tick
 *   now    → dark ring
 *   coming → light ring
 *   off-site → dashed ring, "Off-site"
 *   no worker yet → the name reads "Choose" in amber
 * With `onPick`, tapping a step not started yet opens the worker list.
 */
export function StepDiagram({ steps, onPick }: { steps: PlanStep[]; onPick?: (step: PlanStep) => void }) {
  if (!steps.length) return <p className="text-xs text-ink-muted">No in-shop steps.</p>;
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1">
      <ol className="flex items-start sm:min-w-max">
        {steps.map((step, i) => {
          const done = step.state === "done";
          const now = step.state === "now";
          const editable = Boolean(onPick) && canChange(step);
          const missing = !step.offSite && !step.staff && !done;
          const circle = (
            <span
              className={clsx(
                "relative flex h-10 w-10 items-center justify-center rounded-full border bg-surface",
                done
                  ? "border-line bg-canvas text-ink-faint"
                  : now
                    ? "border-2 border-ink text-ink"
                    : step.offSite
                      ? "border-dashed border-line-strong text-ink-muted"
                      : "border-line-strong text-ink-muted"
              )}
            >
              <StageIcon stage={step.stage} className="h-[18px] w-[18px]" />
              {done && (
                <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-surface text-ink-muted ring-1 ring-line">
                  <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={3} aria-hidden>
                    <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              )}
            </span>
          );
          const who = step.offSite
            ? "Off-site"
            : step.staff
              ? `${step.staff.name}${step.mixed ? " +" : ""}`
              : done
                ? ""
                : editable
                  ? "Choose"
                  : "No worker";
          const body = (
            <>
              {circle}
              <span className={clsx("mt-1 text-[11px] leading-tight", now ? "font-semibold text-ink" : "text-ink-muted")}>
                {shortStage(step.stage)}
              </span>
              {step.partCodes.length > 0 && (
                <span className="text-[10px] leading-tight text-ink-faint">{step.partCodes.map(partName).join(", ")}</span>
              )}
              <span
                className={clsx(
                  "mt-0.5 block w-full truncate text-[11px] leading-tight",
                  step.offSite
                    ? "italic text-ink-faint"
                    : missing
                      ? "font-semibold text-amber-700"
                      : done
                        ? "text-ink-faint"
                        : "font-medium text-ink",
                  editable && "underline decoration-line-strong decoration-dotted underline-offset-2"
                )}
              >
                {step.staff && !step.offSite ? (
                  <>
                    <span className="sm:hidden">{who.split(" ")[0]}</span>
                    <span className="hidden sm:inline">{who}</span>
                  </>
                ) : (
                  who
                )}
              </span>
            </>
          );
          return (
            <Fragment key={step.stage}>
              {i > 0 && (
                <li aria-hidden className="mt-5 hidden w-5 items-center sm:flex">
                  <span className="h-px flex-1 bg-line-strong" />
                </li>
              )}
              <li className="min-w-0 flex-1 sm:w-[76px] sm:flex-none">
                {editable ? (
                  <button
                    type="button"
                    onClick={() => onPick!(step)}
                    className="flex w-full flex-col items-center rounded-control py-1 text-center hover:bg-canvas"
                    aria-label={`${stageLabel(step.stage)}: ${step.staff?.name || "no worker"} — change`}
                  >
                    {body}
                  </button>
                ) : (
                  <div className="flex flex-col items-center py-1 text-center" title={stageLabel(step.stage)}>
                    {body}
                  </div>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </div>
  );
}

/** The skilled workers for one step, one tap each. */
export function WorkerPicker({
  title,
  subtitle,
  step,
  staff,
  busy,
  onChoose,
  onClose
}: {
  title: string;
  subtitle?: string;
  step: PlanStep;
  staff: Staff[];
  busy?: boolean;
  onChoose: (staffId: string) => void;
  onClose: () => void;
}) {
  const options = staff
    .filter((s) => (s.active !== false && canDo(s, step.stage)) || s._id === step.staff?._id)
    .sort((a, b) => (a.status === "OFF_DUTY" ? 1 : 0) - (b.status === "OFF_DUTY" ? 1 : 0) || (a.activeAssignmentCount || 0) - (b.activeAssignmentCount || 0));
  return (
    <div
      className="overlay-in fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div className="w-full max-w-sm rounded-lg bg-surface p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line-strong text-ink-muted">
            <StageIcon stage={step.stage} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-ink">{title}</p>
            {subtitle && <p className="truncate text-xs text-ink-muted">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="min-h-9 px-2 text-ink-muted hover:text-ink" aria-label="Close">
            ✕
          </button>
        </div>
        {options.length === 0 ? (
          <p className="text-sm text-ink-muted">No one on the team has this skill yet. Add it under Staff.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-control border border-line">
            {options.map((s) => {
              const current = s._id === step.staff?._id;
              return (
                <li key={s._id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => (current ? onClose() : onChoose(s._id))}
                    className={clsx(
                      "flex min-h-12 w-full items-center justify-between gap-3 px-3 text-left text-sm",
                      current ? "bg-canvas font-semibold text-ink" : "text-ink hover:bg-canvas"
                    )}
                  >
                    <span className="min-w-0 truncate">
                      {current && <span aria-hidden>✓ </span>}
                      {s.name}
                      {s.status === "OFF_DUTY" && <span className="ml-1 text-xs font-normal text-ink-faint">· off today</span>}
                    </span>
                    <span className="shrink-0 text-xs font-normal text-ink-muted">
                      {s.activeAssignmentCount || 0} {s.activeAssignmentCount === 1 ? "job" : "jobs"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
