import { askConfirm } from "@/components/ui/Confirm";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";

export type RowAction = {
  label: string;
  to?: string;
  onClick?: () => void;
  danger?: boolean;
  confirm?: string;
  hidden?: boolean;
};

export function RowActions({
  actions,
  align = "right",
  label = "Actions"
}: {
  actions: RowAction[];
  align?: "left" | "right";
  label?: string;
}) {
  const visible = actions.filter((a) => !a.hidden);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [flip, setFlip] = useState(false);

  // Keep the menu on screen: if it would run off the left or right edge, open it the other way.
  useLayoutEffect(() => {
    if (!open) {
      setFlip(false);
      return;
    }
    const rect = menuRef.current?.getBoundingClientRect();
    if (!rect) return;
    if (rect.left < 8 || rect.right > window.innerWidth - 8) setFlip(true);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!visible.length) return null;

  async function run(action: RowAction) {
    setOpen(false);
    if (action.confirm && !(await askConfirm({ title: `${action.label}?`, body: action.confirm, action: action.danger ? "Delete" : "Yes", danger: action.danger }))) return;
    action.onClick?.();
  }

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-12 min-w-12 items-center justify-center rounded-control border border-line bg-surface text-lg transition active:scale-95 font-semibold text-ink hover:bg-canvas"
      >
        ⋯
      </button>
      {open && (
        <div
          id={menuId}
          ref={menuRef}
          role="menu"
          className={clsx(
            "menu-in absolute z-20 mt-1 min-w-[12rem] overflow-hidden rounded-2xl border border-line bg-surface py-1 shadow-lift",
            (align === "right") !== flip ? "right-0" : "left-0"
          )}
        >
          {visible.map((action) =>
            action.to && !action.onClick ? (
              <Link
                key={action.label}
                role="menuitem"
                to={action.to}
                className="flex min-h-12 items-center px-3 text-sm text-ink hover:bg-canvas"
                onClick={() => setOpen(false)}
              >
                {action.label}
              </Link>
            ) : (
              <button
                key={action.label}
                type="button"
                role="menuitem"
                className={clsx(
                  "flex min-h-12 w-full items-center px-3 text-left text-sm hover:bg-canvas",
                  action.danger ? "text-red-800" : "text-ink"
                )}
                onClick={() => void run(action)}
              >
                {action.label}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
