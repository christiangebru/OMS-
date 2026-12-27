import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";

const OUT_MS = 140;

/** Open and close, with a moment for the closing movement. */
export function useFloating() {
  const [state, setState] = useState<"shut" | "open" | "leaving">("shut");
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return {
    open: state === "open",
    shown: state !== "shut",
    leaving: state === "leaving",
    show: () => {
      window.clearTimeout(timer.current);
      setState("open");
    },
    hide: () => {
      window.clearTimeout(timer.current);
      setState((s) => (s === "shut" ? s : "leaving"));
      timer.current = window.setTimeout(() => setState("shut"), OUT_MS);
    }
  };
}

/** What a field is called: its own label, or the words written above it. */
export function fieldName(el: HTMLElement | null) {
  if (!el) return "";
  const label = (el as HTMLButtonElement).labels?.[0];
  const words =
    label?.querySelector(".ui-label")?.textContent ||
    el.getAttribute("aria-label") ||
    (label && !label.contains(el) ? label.textContent : label?.firstChild?.textContent) ||
    el.closest("[role=group]")?.getAttribute("aria-label") ||
    // The edit page writes the label just above, not around it.
    el.parentElement?.parentElement?.querySelector("label")?.textContent;
  return (words || "").trim();
}

/** A list or calendar that opens under its field on a computer and from the bottom on a phone. */
export function Floating({
  anchor,
  leaving,
  onClose,
  onKeyDown,
  fit = false,
  children
}: {
  anchor: HTMLElement;
  leaving: boolean;
  onClose: () => void;
  onKeyDown?: (e: KeyboardEvent) => void;
  /** At least as wide as the field. */
  fit?: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const [phone] = useState(() => window.innerWidth < 640);
  const [place, setPlace] = useState<{ left: number; top: number; up: boolean; max: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    if (phone) {
      const before = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = before;
      };
    }
    let side: boolean | null = null; // above or below, decided once
    function follow() {
      if (!box.current) return;
      const a = anchor.getBoundingClientRect();
      if (a.bottom < 0 || a.top > window.innerHeight) return close.current();
      const h = box.current.scrollHeight + 2;
      const w = box.current.offsetWidth;
      const below = window.innerHeight - a.bottom - 14;
      const above = a.top - 14;
      side ??= below < Math.min(h, 520) && above > below;
      const max = Math.max(160, Math.min(520, side ? above : below));
      setPlace({
        left: Math.max(8, Math.min(a.left, window.innerWidth - w - 8)),
        top: side ? a.top - Math.min(h, max) - 6 : a.bottom + 6,
        up: side,
        max
      });
    }
    const scrolled = (e: Event) => {
      if (!(e.target instanceof Node) || !box.current?.contains(e.target)) follow();
    };
    const resized = () => {
      side = null;
      follow();
    };
    follow();
    window.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", resized);
    return () => {
      window.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", resized);
    };
  }, [anchor, phone]);

  return createPortal(
    <div
      data-side-panel=""
      className={clsx("fixed inset-0 z-[80] print:hidden", phone && "flex items-end bg-ink/30 transition-colors", phone && (leaving ? "!bg-transparent" : "scrim"), leaving && "pointer-events-none")}
      onKeyDown={onKeyDown}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
    >
      <div
        ref={box}
        className={clsx(
          "glass glass-panel overflow-y-auto overscroll-contain",
          phone
            ? "max-h-[80vh] w-full rounded-t-3xl p-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
            : "absolute rounded-2xl p-1.5",
          phone ? (leaving ? "drop-out" : "drop-in") : leaving ? "float-out" : "float-in"
        )}
        style={
          phone
            ? undefined
            : {
                left: place?.left ?? 0,
                top: place?.top ?? 0,
                maxHeight: place?.max,
                minWidth: fit ? Math.max(180, anchor.offsetWidth) : undefined,
                maxWidth: "min(92vw, 440px)",
                transformOrigin: place?.up ? "bottom" : "top",
                visibility: place ? undefined : "hidden"
              }
        }
      >
        {phone && <span aria-hidden className="mx-auto mb-2 block h-1 w-10 rounded-full bg-line-strong" />}
        {children}
      </div>
    </div>,
    document.body
  );
}
