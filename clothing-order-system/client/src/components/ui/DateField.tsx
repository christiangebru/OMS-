import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { NavIcon } from "@/components/Layout/NavIcon";
import { dateLocale } from "@/lib/i18n";
import { dayDate, dayOf, plusDays, plusMonths, today } from "@/lib/day";
import { Floating, fieldName, useFloating } from "./Floating";

type FieldProps = {
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  min?: string;
  max?: string;
  required?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
};

const QUICK: Array<[string, (d: string) => string]> = [
  ["Today", (d) => d],
  ["1 week", (d) => plusDays(d, 7)],
  ["2 weeks", (d) => plusDays(d, 14)],
  ["1 month", (d) => plusMonths(d, 1)]
];

/** Monday first. 1 January 2024 was a Monday. */
const WEEKDAYS = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(dateLocale, { weekday: "short" }));

/** The field and its pop-up, shared by the day and month choosers. */
function Picker({
  value,
  shown,
  empty,
  required,
  className = "ui-input",
  id,
  label,
  children
}: {
  value: string;
  shown: string;
  empty: string;
  required?: boolean;
  className?: string;
  id?: string;
  label?: string;
  children: (close: () => void) => ReactNode;
}) {
  const button = useRef<HTMLButtonElement | null>(null);
  const float = useFloating();
  const field = /\bui-input\b/.test(className);
  const close = () => {
    float.hide();
    button.current?.focus({ preventScroll: true });
  };

  function onKeyDown(e: KeyboardEvent<Element>) {
    e.stopPropagation(); // Escape closes the calendar, not the panel around it
    if (e.key === "Escape") return close();
    if (e.key !== "Tab") return;
    const stops = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled):not([tabindex='-1'])")];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
  }

  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={float.open}
        aria-label={label ? `${label}: ${shown || empty}` : undefined}
        onClick={() => (float.open ? close() : float.show())}
        className={clsx("ui-pick items-center justify-between gap-2 text-left", field ? "flex" : "inline-flex", float.open && field && "ui-pick--open", className)}
      >
        <span className={clsx("truncate", !shown && "text-ink-faint")}>{shown || empty}</span>
        <NavIcon name="calendar" className="h-5 w-5 text-accent" />
      </button>
      {required && <input className="sr-only" data-pick="" tabIndex={-1} aria-hidden required value={value} onChange={() => {}} />}
      {float.shown && button.current && (
        <Floating anchor={button.current} leaving={float.leaving} onClose={close} onKeyDown={onKeyDown}>
          <div role="dialog" aria-label={label || fieldName(button.current)} className="mx-auto w-full max-w-sm p-1.5 sm:w-[19.5rem]">
            <p className="px-2 pb-1 text-sm font-semibold text-ink-muted sm:hidden">{label || fieldName(button.current)}</p>
            {children(close)}
          </div>
        </Floating>
      )}
    </>
  );
}

function Arrow({ back, disabled, label, onClick }: { back?: boolean; disabled: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-11 w-11 items-center justify-center rounded-full text-ink transition hover:bg-accent-soft active:scale-90 disabled:opacity-25"
    >
      <NavIcon name="down" className={clsx("h-5 w-5", back ? "rotate-90" : "-rotate-90")} />
    </button>
  );
}

/** A day, chosen on a calendar. Days outside min and max cannot be chosen. */
export function DateField({ value, onChange, min, max, required, className, id, "aria-label": label, note }: FieldProps & { /** Why some days are closed. */ note?: string }) {
  const day = value.slice(0, 10);
  return (
    <Picker
      value={day}
      shown={day ? dayDate(day).toLocaleDateString(dateLocale, { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : ""}
      empty="Choose a date"
      required={required}
      className={className}
      id={id}
      label={label}
    >
      {(close) => (
        <Calendar
          day={day}
          min={min}
          max={max}
          note={note}
          onPick={(d) => {
            onChange({ target: { value: d } });
            close();
          }}
          clearable={!required && Boolean(day)}
        />
      )}
    </Picker>
  );
}

function Calendar({ day, min, max, note, clearable, onPick }: { day: string; min?: string; max?: string; note?: string; clearable: boolean; onPick: (d: string) => void }) {
  const now = today();
  const closed = (d: string) => Boolean((min && d < min) || (max && d > max));
  const inside = (d: string) => (min && d < min ? min : max && d > max ? max : d);
  const [active, setActive] = useState(() => inside(day || now));
  const [way, setWay] = useState<"" | "next" | "back">("");
  const grid = useRef<HTMLDivElement | null>(null);
  const from = useRef<number | null>(null);
  const byKeys = useRef(true);
  const month = active.slice(0, 7);

  function go(to: string) {
    const d = inside(to);
    if (d.slice(0, 7) !== month) setWay(d > active ? "next" : "back");
    setActive(d);
  }
  useEffect(() => {
    if (byKeys.current) grid.current?.querySelector<HTMLElement>(`[data-day="${active}"]`)?.focus({ preventScroll: true });
    byKeys.current = false;
  }, [active]);

  const first = dayDate(`${month}-01`);
  const blanks = (first.getDay() + 6) % 7;
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const days = Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  const backShut = Boolean(min && min.slice(0, 7) >= month);
  const nextShut = Boolean(max && max.slice(0, 7) <= month);
  const quick = QUICK.map(([name, at]) => [name, at(now)] as const).filter(([, d]) => !closed(d));

  function onKeyDown(e: KeyboardEvent) {
    const to: Record<string, () => string> = {
      ArrowLeft: () => plusDays(active, -1),
      ArrowRight: () => plusDays(active, 1),
      ArrowUp: () => plusDays(active, -7),
      ArrowDown: () => plusDays(active, 7),
      PageUp: () => plusMonths(active, -1),
      PageDown: () => plusMonths(active, 1)
    };
    if (!to[e.key]) return;
    e.preventDefault();
    byKeys.current = true;
    go(to[e.key]());
  }

  return (
    <>
      <div className="flex items-center justify-between">
        <Arrow back label="Month before" disabled={backShut} onClick={() => go(plusMonths(active, -1))} />
        <p aria-live="polite" className="text-base font-semibold text-ink">
          {first.toLocaleDateString(dateLocale, { month: "long", year: "numeric" })}
        </p>
        <Arrow label="Next month" disabled={nextShut} onClick={() => go(plusMonths(active, 1))} />
      </div>
      <div aria-hidden className="mt-1 grid grid-cols-7 text-center text-[11px] font-semibold text-ink-faint">
        {WEEKDAYS.map((w) => (
          <span key={w} className="truncate py-1">{w}</span>
        ))}
      </div>
      <div
        ref={grid}
        key={month}
        onKeyDown={onKeyDown}
        onTouchStart={(e) => (from.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          const moved = from.current === null ? 0 : e.changedTouches[0].clientX - from.current;
          from.current = null;
          if (moved < -50 && !nextShut) go(plusMonths(active, 1));
          if (moved > 50 && !backShut) go(plusMonths(active, -1));
        }}
        className={clsx("grid min-h-[16.5rem] grid-cols-7 content-start justify-items-center sm:min-h-[15rem]", way === "next" && "cal-next", way === "back" && "cal-back")}
      >
        {blanks > 0 && <span style={{ gridColumn: `span ${blanks}` }} />}
        {days.map((d) => {
          const on = d === day;
          const shut = closed(d);
          return (
            <button
              key={d}
              type="button"
              data-day={d}
              tabIndex={d === active ? 0 : -1}
              disabled={shut}
              aria-pressed={on}
              aria-label={dayDate(d).toLocaleDateString(dateLocale, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
              onClick={() => onPick(d)}
              className={clsx(
                "flex h-11 w-11 items-center justify-center rounded-full text-base tabular transition active:scale-90 sm:h-10 sm:w-10 sm:text-sm",
                shut ? "cursor-not-allowed text-ink-faint opacity-40" : on ? "pop-in bg-accent font-semibold text-white" : "text-ink hover:bg-accent-soft",
                d === now && !on && "font-semibold ring-1 ring-inset ring-accent"
              )}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
      {note && <p className="px-1 pt-1 text-xs text-ink-muted">{note}</p>}
      {(quick.length > 0 || clearable) && (
        <div className="mt-2 flex flex-wrap gap-1.5 border-t border-line pt-3">
          {quick.map(([name, d]) => (
            <button key={name} type="button" onClick={() => onPick(d)} className="min-h-10 rounded-full bg-accent-soft px-3 sm:px-2.5 text-xs font-semibold text-accent transition hover:bg-brand-100 active:scale-95">
              {name}
            </button>
          ))}
          {clearable && (
            <button type="button" onClick={() => onPick("")} className="min-h-10 rounded-full px-3 text-xs font-semibold text-ink-muted transition hover:bg-canvas active:scale-95">
              Clear
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** A month: "2027-01". */
export function MonthField({ value, onChange, required, className, id, "aria-label": label }: FieldProps) {
  return (
    <Picker
      value={value}
      shown={value ? dayDate(`${value}-01`).toLocaleDateString(dateLocale, { month: "long", year: "numeric" }) : ""}
      empty="Choose a month"
      required={required}
      className={className}
      id={id}
      label={label}
    >
      {(close) => (
        <Months
          value={value}
          onPick={(m) => {
            onChange({ target: { value: m } });
            close();
          }}
        />
      )}
    </Picker>
  );
}

function Months({ value, onPick }: { value: string; onPick: (m: string) => void }) {
  const now = dayOf(new Date()).slice(0, 7);
  const [year, setYear] = useState(Number((value || now).slice(0, 4)));
  const [way, setWay] = useState("");
  return (
    <>
      <div className="flex items-center justify-between">
        <Arrow back label="Year before" disabled={false} onClick={() => (setYear(year - 1), setWay("cal-back"))} />
        <p aria-live="polite" className="text-base font-semibold tabular text-ink">{year}</p>
        <Arrow label="Next year" disabled={false} onClick={() => (setYear(year + 1), setWay("cal-next"))} />
      </div>
      <div key={year} className={clsx("mt-2 grid grid-cols-3 gap-1.5", way)}>
        {Array.from({ length: 12 }, (_, i) => {
          const m = `${year}-${String(i + 1).padStart(2, "0")}`;
          const on = m === value;
          return (
            <button
              key={m}
              type="button"
              aria-pressed={on}
              onClick={() => onPick(m)}
              className={clsx(
                "min-h-12 rounded-xl text-sm transition active:scale-95",
                on ? "pop-in bg-accent font-semibold text-white" : "text-ink hover:bg-accent-soft",
                m === now && !on && "font-semibold ring-1 ring-inset ring-accent"
              )}
            >
              {new Date(year, i, 1).toLocaleDateString(dateLocale, { month: "short" })}
            </button>
          );
        })}
      </div>
    </>
  );
}
