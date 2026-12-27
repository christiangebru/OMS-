import { useState, type KeyboardEvent, type PointerEvent } from "react";
import clsx from "clsx";
import { FilterChips } from "@/components/ui/FilterChips";
import { dayDate } from "@/lib/day";
import { dateLocale } from "@/lib/i18n";

export interface TrendPoint {
  at: string;
  orders: number;
  garments: number;
  dress: number;
  shirt: number;
  trouser: number;
  meters: number;
  received?: number;
}
type Key = Exclude<keyof TrendPoint, "at">;
type By = "day" | "week" | "month" | "year";

const SHORT: Record<By, Intl.DateTimeFormatOptions> = {
  day: { month: "short", day: "numeric" },
  week: { month: "short", day: "numeric" },
  month: { month: "short" },
  year: { year: "numeric" }
};

/** One column per day, week or month. Touch or point at a column to read it. */
export function TrendCard({
  title = "Trend",
  trend,
  measures
}: {
  title?: string;
  trend: { by: By; points: TrendPoint[] };
  measures: Array<{ id: Key; label: string; format?: (n: number) => string }>;
}) {
  const [shown, setShown] = useState(measures[0].id);
  const [at, setAt] = useState<number | null>(null);
  const measure = measures.find((m) => m.id === shown) || measures[0];
  const format = measure.format || String;
  const { points, by } = trend;
  const values = points.map((p) => p[measure.id] || 0);
  const top = Math.max(...values);
  const total = Math.round(values.reduce((a, b) => a + b, 0) * 10) / 10;
  const name = (i: number, long = false) => {
    const day = dayDate(points[i].at).toLocaleDateString(dateLocale, long && by === "month" ? { month: "long", year: "numeric" } : SHORT[by]);
    return long && by === "week" ? `Week from ${day}` : day;
  };
  const best = values.indexOf(top);
  const marks = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(points.length - 1, Math.floor(((e.clientX - box.left) / box.width) * points.length))));
  };
  const key = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    setAt((i) => Math.max(0, Math.min(points.length - 1, i === null ? (step > 0 ? 0 : points.length - 1) : i + step)));
  };

  return (
    <section className="break-inside-avoid rounded-2xl border border-line bg-surface p-5">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {measures.length > 1 && (
        <div className="mt-3 print:hidden">
          <FilterChips options={measures.map(({ id, label }) => ({ id, label }))} value={shown} onChange={setShown} ariaLabel="Show" />
        </div>
      )}
      {top <= 0 ? (
        <p className="py-6 text-center text-sm text-ink-muted">Nothing in this period.</p>
      ) : (
        <>
          <p className="mt-2 flex flex-wrap items-baseline gap-x-2" aria-live="polite">
            <span className="text-xl font-semibold tabular text-ink">{format(at === null ? total : values[at] ?? 0)}</span>
            <span className="text-sm text-ink-muted">{at === null ? "in all" : name(Math.min(at, points.length - 1), true)}</span>
          </p>
          <div
            role="group"
            tabIndex={0}
            aria-label={`${measure.label}: ${points.map((_, i) => `${name(i)} ${format(values[i])}`).join(", ")}`}
            className="mt-3 flex h-40 touch-pan-y items-end border-b border-line-strong"
            onPointerMove={point}
            onPointerDown={point}
            onPointerLeave={(e) => e.pointerType === "mouse" && setAt(null)}
            onKeyDown={key}
            onBlur={() => setAt(null)}
          >
            {values.map((v, i) => (
              <span key={points[i].at} className="flex h-full min-w-0 flex-1 items-end justify-center px-px">
                <span
                  className={clsx("block w-full max-w-10 rounded-t bg-accent transition-[height,opacity] duration-300 motion-reduce:transition-none", at !== null && at !== i && "opacity-40")}
                  style={{ height: v ? `max(3px, ${(v / top) * 100}%)` : 0 }}
                />
              </span>
            ))}
          </div>
          <div aria-hidden className="mt-1 flex justify-between text-xs text-ink-muted">
            {marks.map((i) => (
              <span key={i}>{name(i)}</span>
            ))}
          </div>
          {points.length > 1 && <p className="mt-3 text-sm text-ink-muted">{`Highest: ${name(best, true)}, ${format(top)}`}</p>}
        </>
      )}
    </section>
  );
}
