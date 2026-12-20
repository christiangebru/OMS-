import { lang, t, toggleLang } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { navForRole, roleLabel } from "@/lib/roles";
import { Button } from "@/components/ui/Button";
import { NavGroup } from "./Sidebar";
import { BottomBar } from "./BottomBar";

export function Header() {
  const { user, logout } = useAuth();
  const items = navForRole(user?.role);
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);

  // Close the phone menu whenever the page changes.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Which menu entry the current page belongs to (longest matching path wins).
  const current = items
    .filter((i) => (i.to === "/" ? pathname === "/" : pathname === i.to || pathname.startsWith(`${i.to}/`)))
    .sort((a, b) => b.to.length - a.to.length)[0];

  return (
    <>
    <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
      <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3 lg:hidden">
          <Link to="/" className="rounded-control bg-accent px-2 py-1 text-[11px] font-semibold text-white" aria-label="Overview">
            H
          </Link>
          <span className="truncate text-sm font-semibold text-ink">{current ? t(current.label) : "HIRCO LOOM"}</span>
        </div>
        <div className="hidden lg:block" />
        <div className="flex items-center gap-3">
          <div className="hidden text-right sm:block">
            <p className="text-xs font-semibold text-ink">{user?.name}</p>
            <p className="text-[11px] capitalize text-ink-muted">{roleLabel(user?.role)}</p>
          </div>
          <Button variant="secondary" size="sm" type="button" onClick={toggleLang} lang={lang === "am" ? "en" : "am"}>
            {lang === "am" ? "English" : "አማርኛ"}
          </Button>
          <Button variant="secondary" size="sm" type="button" className="hidden lg:inline-flex" onClick={() => logout()}>
            {t("Log out")}
          </Button>
        </div>
      </div>

      {open && (
        <div id="phone-menu" className="max-h-[calc(100dvh-7.5rem)] overflow-y-auto border-t border-line bg-surface lg:hidden">
          <nav className="space-y-5 p-3" aria-label="Menu">
            <NavGroup label="" items={items.filter((i) => i.group === "main")} large />
            <NavGroup label="Production" items={items.filter((i) => i.group === "production")} large />
            <NavGroup label="People" items={items.filter((i) => i.group === "people")} large />
          </nav>
          <div className="flex items-center justify-between gap-3 border-t border-line px-6 py-4">
            <div>
              <p className="text-sm font-semibold text-ink">{user?.name}</p>
              <p className="text-xs text-ink-muted">{roleLabel(user?.role)}</p>
            </div>
            <Button variant="secondary" type="button" onClick={() => logout()}>
              {t("Log out")}
            </Button>
          </div>
        </div>
      )}
    </header>
    <BottomBar menuOpen={open} onMenu={() => setOpen((o) => !o)} />
    </>
  );
}
