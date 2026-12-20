import { t } from "@/lib/i18n";
import { NavLink } from "react-router-dom";
import clsx from "clsx";
import { useAuth } from "@/context/AuthContext";
import { navForRole } from "@/lib/roles";
import { NavIcon, type IconName } from "./NavIcon";

export function Sidebar() {
  const { user } = useAuth();
  const items = navForRole(user?.role);
  const main = items.filter((i) => i.group === "main");
  const production = items.filter((i) => i.group === "production");
  const people = items.filter((i) => i.group === "people");

  return (
    <aside className="hidden w-[232px] shrink-0 border-r border-line bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:overflow-y-auto">
      <div className="flex h-14 items-center gap-2.5 border-b border-line px-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-control bg-accent text-[11px] font-semibold tracking-wide text-white">
          H
        </div>
        <div>
          <p className="text-sm font-semibold leading-none text-ink">HIRCO</p>
          <p className="mt-0.5 text-[11px] text-ink-muted">LOOM</p>
        </div>
      </div>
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
                "flex items-center gap-3 rounded-control px-3 text-sm transition-colors",
                large ? "py-3 text-base" : "py-2",
                isActive
                  ? "bg-accent-soft font-medium text-accent"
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
