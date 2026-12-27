import { Select } from "@/components/ui/Select";
import clsx from "clsx";
import type { PlanStep, Staff } from "@/lib/types";
import { stageLabel } from "@/lib/format";
import { canDo } from "@/lib/boardGroups";
import { partName } from "@/lib/labels";
import { stageTone } from "@/lib/stageColors";

/**
 * A garment's worker plan: each step and who does it. Filled automatically;
 * with `onChange` the steps not started yet can be given to someone else.
 */
export function WorkerPlan({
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
    <ol className="flex flex-wrap gap-1.5">
      {steps.map((step) => {
        const editable = Boolean(onChange) && !step.offSite && (step.state === "next" || step.state === "later");
        const options = staff.filter((s) => (s.active !== false && canDo(s, step.stage)) || s._id === step.staff?._id);
        return (
          <li
            key={step.stage}
            className={clsx(
              "min-w-[112px] flex-1 border border-l-4 px-2 py-1.5 sm:flex-none",
              stageTone(step.offSite ? "OFF_SITE" : step.stage).edge,
              step.state === "now"
                ? "border-accent bg-accent-soft"
                : step.state === "done"
                  ? "border-line bg-canvas text-ink-faint"
                  : !step.staff && !step.offSite
                    ? "border-amber-300 bg-amber-50"
                    : "border-line bg-surface"
            )}
          >
            <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
              {step.state === "done" ? "✓ " : step.state === "now" ? "● " : ""}
              {stageLabel(step.stage)}
              {step.partCodes.length > 0 && <span className="font-normal normal-case"> · {step.partCodes.map(partName).join(", ")}</span>}
            </p>
            {step.offSite ? (
              <p className="text-sm italic text-ink-muted">Off-site</p>
            ) : editable && options.length ? (
              <Select
                className="mt-0.5 w-full bg-transparent text-sm font-semibold text-ink"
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
              </Select>
            ) : (
              <p className={clsx("truncate text-sm", step.staff ? "font-semibold text-ink" : "text-amber-900")}>
                {step.staff?.name || (editable ? `No one has this skill` : "No worker yet")}
                {step.mixed && <span className="font-normal text-ink-muted"> +</span>}
                {step.waiting && <span className="ml-1 text-xs font-normal text-ink-muted">(in pile)</span>}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Steps with no worker that someone on the team could take. */
export function unplannedSteps(steps: PlanStep[] | null | undefined, staff: Staff[]) {
  return (steps || []).filter(
    (s) =>
      !s.offSite &&
      !s.staff &&
      (s.state === "next" || s.state === "later") &&
      staff.some((w) => w.active !== false && w.status !== "OFF_DUTY" && canDo(w, s.stage))
  );
}
