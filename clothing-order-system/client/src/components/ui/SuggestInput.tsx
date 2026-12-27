import { useState, type InputHTMLAttributes } from "react";
import clsx from "clsx";
import { NavIcon } from "@/components/Layout/NavIcon";

/** A name to type, with known names offered under it. */
export function SuggestInput({
  names,
  value,
  onValue,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { names: string[]; value: string; onValue: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const q = value.trim().toLowerCase();
  const found = [...new Set(names)].filter((n) => n.toLowerCase().includes(q) && n.toLowerCase() !== q).slice(0, 6);
  const shown = open && found.length > 0;
  const pick = (n: string) => {
    onValue(n);
    setOpen(false);
  };
  return (
    <span className="relative block">
      <input
        {...props}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        value={value}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          onValue(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={(e) => {
          if (!shown) return;
          if (e.key === "ArrowDown") setActive((i) => Math.min(found.length - 1, i + 1));
          else if (e.key === "ArrowUp") setActive((i) => Math.max(-1, i - 1));
          else if (e.key === "Enter" && found[active]) pick(found[active]);
          else if (e.key === "Escape") setOpen(false);
          else return;
          e.preventDefault();
        }}
      />
      {shown && (
        <span role="listbox" className="menu-in glass glass-panel absolute inset-x-0 top-full z-30 mt-1 block rounded-2xl p-1.5">
          {found.map((n, i) => (
            <button
              key={n}
              type="button"
              role="option"
              aria-selected={i === active}
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(n)}
              className={clsx("flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-ink hover:bg-accent-soft", i === active && "bg-accent-soft")}
            >
              <NavIcon name="staff" className="h-5 w-5 text-accent" />
              {n}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
