import { Link, useLocation } from "react-router-dom";
import clsx from "clsx";
import { useAuth } from "@/context/AuthContext";
import { canSee } from "@/lib/roles";
import { t } from "@/lib/i18n";

const ICONS = {
  home: "M4 11.5 12 5l8 6.5M6.5 10v9h11v-9",
  orders: "M8 4h8l3 3v13H5V4h3M9 11h6M9 15h6",
  scan: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M7 12h10",
  floor: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  people: "M16 19c0-2.8-2.2-4.5-4.5-4.5S7 16.200 7 19M11.500 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M17.500 19c0-2-.8-3.300-2-4M15.500 5.500a3 3 0 0 1 0 5",
  more: "M5 7h14M5 12h14M5 17h14"
} as const;

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

/** Phone navigation, within thumb reach: the four everyday screens and the menu. */
export function BottomBar({ menuOpen, onMenu }: { menuOpen: boolean; onMenu: () => void }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const fourth = canSee(user?.role, "production")
    ? { to: "/production", icon: "floor" as const, label: "Floor" }
    : { to: "/customers", icon: "people" as const, label: "Customers" };
  const items = [
    { to: "/", icon: "home" as const, label: "Home" },
    { to: "/orders", icon: "orders" as const, label: "Orders" },
    { to: "/scan", icon: "scan" as const, label: "Scan" },
    fourth
  ];
  const cell = "flex min-h-16 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium";
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] print:hidden lg:hidden">
      {items.map((i) => {
        const on = !menuOpen && (i.to === "/" ? pathname === "/" : pathname.startsWith(i.to));
        return (
          <Link key={i.to} to={i.to} aria-current={on ? "page" : undefined} className={clsx(cell, on ? "text-accent" : "text-ink-muted")}>
            <span className={clsx("flex h-8 w-14 items-center justify-center rounded-full", i.icon === "scan" ? "bg-accent text-white" : on && "bg-accent-soft")}>
              <Icon name={i.icon} />
            </span>
            {t(i.label)}
          </Link>
        );
      })}
      <button type="button" aria-expanded={menuOpen} aria-controls="phone-menu" onClick={onMenu} className={clsx(cell, menuOpen ? "text-accent" : "text-ink-muted")}>
        <span className={clsx("flex h-8 w-14 items-center justify-center rounded-full", menuOpen && "bg-accent-soft")}>
          <Icon name="more" />
        </span>
        {t("More")}
      </button>
    </nav>
  );
}
