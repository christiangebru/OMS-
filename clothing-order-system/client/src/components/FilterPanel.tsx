import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/Button";
import { NavIcon } from "@/components/Layout/NavIcon";
import { t } from "@/lib/i18n";

/**
 * A "Filter" button; the choices slide in from the right. Closes by the ✕,
 * tapping outside, Escape or swiping right.
 */
export function FilterPanel({ active, onReset, children }: { active: number; onReset: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const from = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = before;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        className="flex min-h-11 shrink-0 items-center gap-2 rounded-control border border-line bg-surface px-3.5 text-sm font-medium text-ink hover:bg-canvas"
      >
        <NavIcon name="filter" />
        {t("Filter")}
        {active > 0 && <span className="min-w-5 rounded-full bg-accent px-1.5 text-center text-xs font-semibold text-white">{active}</span>}
      </button>
      {createPortal(
        <div className={`fixed inset-0 z-50 print:hidden ${open ? "" : "invisible"}`} style={{ transition: "visibility .2s" }} data-side-panel={open ? "" : undefined}>
          <div aria-hidden onClick={() => setOpen(false)} className={`absolute inset-0 bg-ink/30 transition-opacity duration-200 ${open ? "opacity-100" : "opacity-0"}`} />
          <aside
            role="dialog"
            aria-label="Filter"
            onTouchStart={(e) => (from.current = e.touches[0].clientX)}
            onTouchEnd={(e) => {
              if (from.current !== null && e.changedTouches[0].clientX - from.current > 70) setOpen(false);
              from.current = null;
            }}
            className={`absolute inset-y-0 right-0 flex w-[320px] max-w-[86vw] flex-col glass-bar glass-panel shadow-xl transition-transform duration-200 ease-out motion-reduce:transition-none ${open ? "translate-x-0" : "translate-x-full"}`}
          >
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
              <h2 className="text-base font-semibold text-ink">Filter</h2>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="-mr-2 flex h-11 w-11 items-center justify-center text-ink-muted">
                <NavIcon name="close" />
              </button>
            </div>
            <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain p-4">{children}</div>
            <div className="flex gap-2 border-t border-line p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <Button type="button" variant="secondary" onClick={onReset} disabled={!active}>
                Reset
              </Button>
              <Button type="button" className="flex-1" onClick={() => setOpen(false)}>
                Show results
              </Button>
            </div>
          </aside>
        </div>,
        document.body
      )}
    </>
  );
}
