import { Logo } from "@/components/Logo";
import { useEffect, useRef } from "react";
import { useAuth } from "@/context/AuthContext";
import { navForRole, roleLabel } from "@/lib/roles";
import { Button } from "@/components/ui/Button";
import { t } from "@/lib/i18n";
import { NavGroup } from "./Sidebar";
import { TibebBand } from "@/components/TibebBand";
import { NavIcon } from "./NavIcon";

/** Phone side bar: slides in from the left by button or by swiping right from the left side. */
export function PhoneMenu({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  const { user, logout } = useAuth();
  const items = navForRole(user?.role);
  const start = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const down = (e: TouchEvent) => {
      const p = e.touches[0];
      // Opening starts near the left side, so sideways lists elsewhere still scroll.
      if (document.querySelector("[data-side-panel]")) return;
      start.current = e.touches.length === 1 && (open || p.clientX < 80) ? { x: p.clientX, y: p.clientY } : null;
    };
    const up = (e: TouchEvent) => {
      const from = start.current;
      start.current = null;
      if (!from || window.matchMedia("(min-width: 1024px)").matches) return;
      const dx = e.changedTouches[0].clientX - from.x;
      const dy = e.changedTouches[0].clientY - from.y;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      setOpen(dx > 0);
    };
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchend", up, { passive: true });
    return () => {
      window.removeEventListener("touchstart", down);
      window.removeEventListener("touchend", up);
    };
  }, [open, setOpen]);

  // The page behind stays still while the menu is open.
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
  }, [open, setOpen]);

  return (
    <div className={`fixed inset-0 z-40 print:hidden lg:hidden ${open ? "" : "invisible"}`} style={{ transition: "visibility .2s" }}>
      <div aria-hidden onClick={() => setOpen(false)} className={`absolute inset-0 bg-ink/30 transition-opacity duration-200 ${open ? "opacity-100" : "opacity-0"}`} />
      <aside
        id="phone-menu"
        aria-label="Menu"
        className={`absolute inset-y-0 left-0 flex w-[280px] max-w-[82vw] flex-col glass-bar glass-panel shadow-xl transition-transform duration-200 ease-out motion-reduce:transition-none ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
          <Logo className="w-36" />
          <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="-mr-2 flex h-11 w-11 items-center justify-center text-ink-muted">
            <NavIcon name="close" />
          </button>
        </div>
        <TibebBand thin className="mb-1 h-5 text-accent opacity-25 w-full shrink-0" />
        <nav className="flex-1 space-y-5 overflow-y-auto overscroll-contain p-3" aria-label="Menu">
          <NavGroup label="" items={items.filter((i) => i.group === "main")} large onPick={() => setOpen(false)} />
          <NavGroup label="Production" items={items.filter((i) => i.group === "production")} large onPick={() => setOpen(false)} />
          <NavGroup label="People" items={items.filter((i) => i.group === "people")} large onPick={() => setOpen(false)} />
        </nav>
        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ink">{user?.name}</p>
            <p className="text-xs text-ink-muted">{roleLabel(user?.role)}</p>
          </div>
          <Button variant="secondary" size="sm" type="button" onClick={() => logout()}>
            {t("Log out")}
          </Button>
        </div>
      </aside>
    </div>
  );
}
