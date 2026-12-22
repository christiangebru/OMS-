import { Link, useLocation } from "react-router-dom";
import clsx from "clsx";
import { useAuth } from "@/context/AuthContext";
import { canSee } from "@/lib/roles";
import { t } from "@/lib/i18n";
import { NavIcon } from "./NavIcon";

/** Phone navigation, within thumb reach: the four everyday screens and the menu. */
export function BottomBar({ menuOpen, onMenu }: { menuOpen: boolean; onMenu: () => void }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const fourth = canSee(user?.role, "production")
    ? { to: "/production", icon: "production" as const, label: "Floor" }
    : { to: "/customers", icon: "customers" as const, label: "Customers" };
  const items = [
    { to: "/", icon: "dashboard" as const, label: "Home" },
    { to: "/orders", icon: "orders" as const, label: "Orders" },
    { to: "/scan", icon: "scan" as const, label: "Scan" },
    fourth
  ];
  const cell = "flex transition-colors active:scale-95 min-h-16 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium";
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface/95 shadow-[0_-6px_24px_-12px_rgb(28_25_22/0.18)] backdrop-blur pb-[env(safe-area-inset-bottom)] print:hidden lg:hidden">
      {items.map((i) => {
        const on = !menuOpen && (i.to === "/" ? pathname === "/" : pathname.startsWith(i.to));
        return (
          <Link key={i.to} to={i.to} aria-current={on ? "page" : undefined} className={clsx(cell, on ? "text-accent" : "text-ink-muted")}>
            <span className={clsx("flex h-8 w-14 items-center justify-center rounded-full", i.icon === "scan" ? "bg-accent text-white shadow-lift" : on && "pill-in bg-accent-soft")}>
              <NavIcon name={i.icon} className="h-6 w-6" />
            </span>
            {t(i.label)}
          </Link>
        );
      })}
      <button type="button" aria-expanded={menuOpen} aria-controls="phone-menu" onClick={onMenu} className={clsx(cell, menuOpen ? "text-accent" : "text-ink-muted")}>
        <span className={clsx("flex h-8 w-14 items-center justify-center rounded-full", menuOpen && "bg-accent-soft")}>
          <NavIcon name="menu" className="h-6 w-6" />
        </span>
        {t("More")}
      </button>
    </nav>
  );
}
