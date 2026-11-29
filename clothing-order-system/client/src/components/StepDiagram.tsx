import { Fragment } from "react";
import clsx from "clsx";
import type { PlanStep, Staff } from "@/lib/types";
import { stageLabel } from "@/lib/format";
import { canDo } from "@/lib/boardGroups";
import { partName } from "@/lib/labels";
import { stageTone } from "@/lib/stageColors";
import { StageIcon } from "@/components/StageIcon";

/**
 * A garment's route as a picture: one circle per step (scissors, pencil,
 * needle, iron…) joined by a line, with who does each step underneath.
 *   done  → green circle with a tick
 *   now   → filled in the step's colour
 *   next / later → outlined in the step's colour
 *   off-site → dashed outline with a van, no worker
 * With `onChange`, steps not started yet can be given to someone else.
 */
export function StepDiagram({
  steps,
  staff = [],
  onChange,
  busyStage
}: {
  steps: PlanStep[];
  staff?: Staff[];
  onChange?: (stage: string, staffId: string) => void;
  busyStage?: string | null;
}) {
  if (!steps.length) return <p className="text-xs text-ink-muted">No in-shop steps.</p>;
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1">
      <ol className="flex min-w-max items-start">
        {steps.map((step, i) => {
          const tone = stageTone(step.stage);
          const done = step.state === "done";
          const now = step.state === "now";
          const editable = Boolean(onChange) && !step.offSite && (step.state === "next" || step.state === "later");
          const options = staff.filter((s) => (s.active !== false && canDo(s, step.stage)) || s._id === step.staff?._id);
          const missing = !step.offSite && !step.staff && !done;
          return (
            <Fragment key={step.stage}>
              {i > 0 && (
                <li aria-hidden className="mt-[21px] flex w-5 items-center sm:w-7">
                  <span className={clsx("h-0.5 flex-1", done || now ? "bg-emerald-400" : "bg-line-strong")} />
                </li>
              )}
              <li className="flex w-[92px] flex-col items-center text-center">
                <span
                  className={clsx(
                    "relative flex h-11 w-11 items-center justify-center rounded-full border-2",
                    done
                      ? "border-emerald-500 bg-emerald-500 text-white"
                      : now
                        ? clsx(tone.dot, "border-transparent text-white ring-4 ring-accent-soft")
                        : step.offSite
                          ? "border-dashed border-stone-400 bg-surface text-stone-500"
                          : clsx(tone.node, "bg-surface", missing && "border-amber-400")
                  )}
                  title={stageLabel(step.stage)}
                >
                  {done ? (
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.4} aria-hidden>
                      <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : (
                    <StageIcon stage={step.stage} />
                  )}
                  {step.offSite && !done && (
                    <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border border-line bg-surface text-stone-600">
                      <StageIcon stage="OFF_SITE" className="h-3.5 w-3.5" />
                    </span>
                  )}
                </span>
                <span
                  className={clsx(
                    "mt-1.5 text-[11px] font-semibold leading-tight",
                    done ? "text-ink-faint" : now ? "text-ink" : "text-ink-muted"
                  )}
                >
                  {stageLabel(step.stage)}
                </span>
                {step.partCodes.length > 0 && (
                  <span className="text-[10px] leading-tight text-ink-faint">{step.partCodes.map(partName).join(", ")}</span>
                )}
                <span className="mt-1 w-full">
                  {step.offSite ? (
                    <span className="block text-[11px] italic text-stone-600">Off-site</span>
                  ) : editable && options.length ? (
                    <select
                      className={clsx(
                        "w-full rounded-control border px-1 py-0.5 text-center text-[11px] font-semibold",
                        missing ? "border-amber-300 bg-amber-50 text-amber-900" : "border-line bg-surface text-ink"
                      )}
                      value={step.staff?._id || ""}
                      disabled={busyStage === step.stage}
                      onChange={(e) => e.target.value && onChange!(step.stage, e.target.value)}
                      aria-label={`Worker for ${stageLabel(step.stage)}`}
                    >
                      {!step.staff && <option value="">Choose…</option>}
                      {options.map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.name} · {s.activeAssignmentCount || 0}
                          {s.status === "OFF_DUTY" ? " · off" : ""}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span
                      className={clsx(
                        "block truncate text-[11px]",
                        step.staff ? (done ? "text-ink-faint" : "font-semibold text-ink") : "text-amber-800"
                      )}
                    >
                      {step.staff?.name || (done ? "" : editable ? "No one skilled" : "No worker yet")}
                      {step.mixed && " +"}
                      {step.waiting && " (pile)"}
                    </span>
                  )}
                </span>
              </li>
            </Fragment>
          );
        })}
      </ol>
    </div>
  );
}
