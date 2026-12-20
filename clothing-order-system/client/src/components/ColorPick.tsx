import clsx from "clsx";
import { useState } from "react";

/** The usual fabric colours as buttons, plus "Other" to type any colour. */
export function ColorPick({ options, value, onPick }: { options: string[]; value: string; onPick: (v: string) => void }) {
  const current = value === "unspecified" ? "" : value;
  const listed = options.find((o) => o.toLowerCase() === current.trim().toLowerCase());
  const [typing, setTyping] = useState(false);
  const other = typing || Boolean(current && !listed);
  const chip = (on: boolean) =>
    clsx("min-h-10 rounded-control px-3 py-1.5 text-sm", on ? "bg-accent text-white" : "bg-canvas text-ink-muted hover:text-ink");
  return (
    <div className="mb-2 space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const on = !other && listed === opt;
          return (
            <button
              key={opt}
              type="button"
              aria-pressed={on}
              className={chip(on)}
              onClick={() => {
                setTyping(false);
                onPick(on ? "" : opt);
              }}
            >
              {opt}
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={other}
          className={chip(other)}
          onClick={() => {
            setTyping(!other);
            onPick("");
          }}
        >
          Other
        </button>
      </div>
      {other && (
        <input className="ui-input mt-0" aria-label="Other colour" placeholder="Type the colour" maxLength={40} value={current} onChange={(e) => onPick(e.target.value)} />
      )}
    </div>
  );
}
