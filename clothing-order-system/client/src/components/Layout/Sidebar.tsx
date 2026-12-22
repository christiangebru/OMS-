import { Logo } from "@/components/Logo";
import { t } from "@/lib/i18n";
import { NavLink } from "react-router-dom";
import clsx from "clsx";
import { useAuth } from "@/context/AuthContext";
import { navForRole } from "@/lib/roles";
import { TibebBand } from "@/components/TibebBand";
import { NavIcon, type IconName } from "./NavIcon";

export function Sidebar() {
  const { user } = useAuth();
  const items = navForRole(user?.role);
  const main = items.filter((i) => i.group === "main");
  const production = items.filter((i) => i.group === "production");
  const people = items.filter((i) => i.group === "people");

  return (
    <aside className="hidden w-[232px] shrink-0 border-r border-line bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:overflow-y-auto">
      <div className="flex h-14 shrink-0 items-center border-b border-line px-5">
        <Logo className="w-36" />
      </div>
      <TibebBand thin className="mt-1 h-5 text-accent opacity-25 w-full shrink-0" />
      <nav className="flex-1 space-y-6 overflow-y-auto p-3" aria-label="Main">
        <NavGroup label="" items={main} />
        <NavGroup label="Production" items={production} />
        <NavGroup label="People" items={people} />
      </nav>
    </aside>
  );
}

export function NavGroup({
  label,
  items,
  large = false,
  onPick
}: {
  label: string;
  items: { to: string; key: string; label: string; end?: boolean }[];
  /** Phone menu: taller rows so they are easy to tap. */
  large?: boolean;
  onPick?: () => void;
}) {
  if (!items.length) return null;
  return (
    <div>
      {label ? (
        <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-faint">
          {t(label)}
        </p>
      ) : null}
      <div className="space-y-0.5">
        {items.map((l) => (
          <NavLink
            key={l.to}
            to={l.to}
            end={l.end}
            onClick={onPick}
            className={({ isActive }) =>
              clsx(
                "group relative flex items-center gap-3 rounded-control px-3 text-sm transition-colors",
                large ? "py-3 text-base" : "py-2",
                isActive
                  ? "bg-accent-soft font-semibold text-accent before:absolute before:inset-y-2 before:-left-0.5 before:w-1 before:rounded-full before:bg-accent"
                  : "text-ink-muted hover:bg-canvas hover:text-ink"
              )
            }
          >
            <NavIcon name={l.key as IconName} />
            {t(l.label)}
          </NavLink>
        ))}
      </div>
    </div>
  );
}
