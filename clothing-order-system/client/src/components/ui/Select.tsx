import { Children, Fragment, isValidElement, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { NavIcon, type IconName } from "@/components/Layout/NavIcon";
import { t } from "@/lib/i18n";
import { Floating, fieldName, useFloating } from "./Floating";

type Choice = { value: string; label: string; disabled?: boolean; icon?: IconName };

const words = (node: ReactNode): string =>
  Children.toArray(node)
    .map((c) => (isValidElement(c) ? words((c.props as { children?: ReactNode }).children) : String(c)))
    .join("");

/** The <option>s written inside, as plain choices. */
function choicesIn(children: ReactNode): Choice[] {
  return Children.toArray(children).flatMap((c) => {
    if (!isValidElement(c)) return [];
    const p = c.props as { value?: unknown; children?: ReactNode; disabled?: boolean; "data-icon"?: IconName };
    if (c.type === Fragment) return choicesIn(p.children);
    const label = words(p.children).trim();
    return [{ value: String(p.value ?? label), label, disabled: p.disabled, icon: p["data-icon"] }];
  });
}

/**
 * LOOM's own drop-down, written like a <select>: <option>s inside, and
 * onChange gets e.target.value.
 */
export function Select({
  value,
  defaultValue,
  onChange,
  children,
  className = "ui-input",
  disabled,
  required,
  name,
  id,
  "aria-label": ariaLabel
}: {
  value?: string | number;
  defaultValue?: string;
  onChange?: (e: { target: { value: string } }) => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  id?: string;
  "aria-label"?: string;
}) {
  const [own, setOwn] = useState(defaultValue ?? "");
  const now = String(value ?? own);
  const choices = choicesIn(children);
  const chosen = choices.find((c) => c.value === now);
  const button = useRef<HTMLButtonElement | null>(null);
  const list = useRef<HTMLUListElement | null>(null);
  const float = useFloating();
  const [active, setActive] = useState(0);
  const typed = useRef({ text: "", at: 0 });
  const listId = useId();
  const field = /\bui-input\b/.test(className);

  function show() {
    if (disabled || !choices.length) return;
    setActive(Math.max(0, choices.findIndex((c) => c.value === now)));
    button.current?.focus({ preventScroll: true }); // Safari does not focus a tapped button
    float.show();
  }

  function pick(c?: Choice) {
    if (!c || c.disabled) return;
    if (c.value !== now) {
      setOwn(c.value);
      onChange?.({ target: { value: c.value } });
    }
    float.hide();
  }

  // Keep the marked choice in view, moving only the list.
  useEffect(() => {
    const row = float.open ? (list.current?.children[active] as HTMLElement | undefined) : undefined;
    const box = list.current?.parentElement;
    if (!row || !box) return;
    const r = row.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top) box.scrollTop -= b.top - r.top + 8;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom + 8;
  }, [active, float.open]);

  function step(by: number) {
    setActive((i) => {
      let n = i + by;
      while (choices[n]?.disabled) n += by;
      return choices[n] ? n : i;
    });
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!float.open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === "Tab") return float.hide();
    e.stopPropagation(); // Escape closes the list, not the panel around it
    if (e.key === "Escape") float.hide();
    else if (e.key === "ArrowDown") step(1);
    else if (e.key === "ArrowUp") step(-1);
    else if (e.key === "Home") setActive(0);
    else if (e.key === "End") setActive(choices.length - 1);
    else if (e.key === "Enter" || e.key === " ") pick(choices[active]);
    else if (e.key.length === 1) {
      const so = typed.current;
      so.text = (Date.now() - so.at < 800 ? so.text : "") + e.key.toLowerCase();
      so.at = Date.now();
      const hit = choices.findIndex((c) => !c.disabled && c.label.toLowerCase().startsWith(so.text));
      if (hit >= 0) setActive(hit);
      return;
    } else return;
    e.preventDefault();
  }

  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={float.open}
        aria-controls={float.shown ? listId : undefined}
        aria-activedescendant={float.open ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (float.open ? float.hide() : show())}
        onKeyDown={onKeyDown}
        className={clsx("ui-pick items-center justify-between gap-2 text-left disabled:opacity-60", field ? "flex" : "inline-flex", float.open && field && "ui-pick--open", className)}
      >
        <span className="flex min-w-0 items-center gap-2">
          {chosen?.icon && <NavIcon name={chosen.icon} className="h-5 w-5 text-accent" />}
          <span className={clsx("truncate", field && (!chosen || chosen.label === t("Choose…")) && "text-ink-faint")}>{chosen ? chosen.label : "Choose…"}</span>
        </span>
        <NavIcon name="down" className={clsx("h-4 w-4 text-ink-faint transition-transform duration-200", float.open && "rotate-180")} />
      </button>
      {(name || required) && (
        <input className="sr-only" data-pick="" tabIndex={-1} aria-hidden name={name} required={required} disabled={disabled} value={now} onChange={() => {}} />
      )}
      {float.shown && button.current && (
        <Floating anchor={button.current} leaving={float.leaving} onClose={float.hide} fit>
          <p className="px-3 pb-2 text-base font-semibold text-ink sm:hidden">{fieldName(button.current)}</p>
          <ul ref={list} id={listId} role="listbox" aria-label={fieldName(button.current)} className={clsx(/\bcapitalize\b/.test(className) && "capitalize")}>
            {choices.map((c, i) => {
              const on = c.value === now;
              return (
                <li
                  key={`${c.value}-${i}`}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={on}
                  aria-disabled={c.disabled}
                  // The field keeps the keyboard.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseMove={() => active !== i && setActive(i)}
                  onClick={() => pick(c)}
                  style={{ animationDelay: `${Math.min(i, 8) * 18}ms` }}
                  className={clsx(
                    "row-in flex min-h-12 cursor-pointer select-none items-center gap-3 rounded-xl px-3 py-2 text-base transition-colors duration-100 sm:min-h-10 sm:text-sm",
                    c.disabled ? "cursor-not-allowed text-ink-faint opacity-60" : on ? "bg-accent font-semibold text-white" : i === active ? "bg-accent-soft text-ink" : "text-ink"
                  )}
                >
                  {c.icon && <NavIcon name={c.icon} className={clsx("h-5 w-5", !on && "text-accent")} />}
                  <span className="min-w-0 flex-1">{c.label}</span>
                  {on && <NavIcon name="check" className="draw h-4 w-4" />}
                </li>
              );
            })}
          </ul>
        </Floating>
      )}
    </>
  );
}
