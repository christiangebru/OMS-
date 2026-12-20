import { lang, t, toggleLang } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { navForRole, roleLabel } from "@/lib/roles";
import { Button } from "@/components/ui/Button";
import { NavIcon } from "./NavIcon";
import { PhoneMenu } from "./PhoneMenu";
import { BottomBar } from "./BottomBar";

export function Header() {
  const { user, logout } = useAuth();
  const items = navForRole(user?.role);
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);

  // Close the phone menu whenever the page changes.
  useEffect(() => setOpen(false), [pathname]);

  // Which menu entry the current page belongs to (longest matching path wins).
  const current = items
    .filter((i) => (i.to === "/" ? pathname === "/" : pathname === i.to || pathname.startsWith(`${i.to}/`)))
    .sort((a, b) => b.to.length - a.to.length)[0];

  return (
    <>
    <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
      <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3 lg:hidden">
          <button type="button" aria-label="Open menu" aria-expanded={open} aria-controls="phone-menu" onClick={() => setOpen(true)} className="-ml-2 flex h-11 w-11 items-center justify-center rounded-control text-ink">
            <NavIcon name="menu" className="h-6 w-6" />
          </button>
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
    </header>
    <PhoneMenu open={open} setOpen={setOpen} />
    <BottomBar menuOpen={open} onMenu={() => setOpen((o) => !o)} />
    </>
  );
}
