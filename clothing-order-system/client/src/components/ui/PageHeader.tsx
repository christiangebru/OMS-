import clsx from "clsx";
import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { NavIcon, type IconName } from "@/components/Layout/NavIcon";

const ICON_BY_PATH: Record<string, IconName> = {
  orders: "orders",
  garments: "orders",
  customers: "customers",
  owed: "owed",
  production: "production",
  scan: "scan",
  distribution: "distribution",
  labels: "labels",
  "off-site": "offsite",
  payroll: "payroll",
  staff: "staff",
  settings: "settings",
  "settings/reports": "reports",
  "settings/staff": "staff",
  "settings/prices": "prices",
  "settings/logins": "logins",
  "settings/system": "system"
};

/** The drawing of the menu section this page belongs to. */
function sectionIcon(path: string) {
  const [first, second] = path.split("/").filter(Boolean);
  return ICON_BY_PATH[`${first}/${second}`] || ICON_BY_PATH[first] || null;
}

export function PageHeader({
  title,
  description,
  hint,
  actions
}: {
  title: string;
  /** Facts about this page (a phone number, a date). */
  description?: string;
  /** An explanation of the page: left out on phones. */
  hint?: string;
  actions?: ReactNode;
}) {
  const icon = sectionIcon(useLocation().pathname);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:items-end">
      <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-ink sm:text-[1.375rem]">
        {icon && (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent print:hidden">
            <NavIcon name={icon} className="h-6 w-6" />
          </span>
        )}
        {title}
      </h1>
      {actions ? <div className="flex flex-wrap items-center justify-end gap-2 sm:row-span-2">{actions}</div> : <span />}
      {hint && <p className="col-span-2 hidden max-w-2xl text-sm text-ink-muted sm:col-span-1 sm:block">{hint}</p>}
      {description && <p className="col-span-2 max-w-2xl text-sm text-ink-muted sm:col-span-1">{description}</p>}
    </div>
  );
}

export function EmptyState({
  title,
  body,
  action
}: {
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  const icon = sectionIcon(useLocation().pathname) || "orders";
  return (
    <div className="ui-card px-6 py-12 text-center">
      <span aria-hidden className="pop-in relative mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-accent-soft text-accent">
        <span className="absolute inset-1.5 rounded-full border border-dashed border-accent/40" />
        <NavIcon name={icon} className="h-9 w-9" />
      </span>
      <p className="text-sm font-semibold text-ink">{title}</p>
      {body && <p className="max-sm:hidden mx-auto mt-1 max-w-md text-sm text-ink-muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = "Could not load this view",
  message,
  onRetry
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="rounded-control border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
      <p className="font-semibold">{title}</p>
      <p className="mt-1">{message}</p>
      {onRetry && (
        <button type="button" className="mt-2 font-semibold underline" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("shimmer rounded-2xl", className)} />;
}

export function Badge({
  children,
  tone = "neutral"
}: {
  children: ReactNode;
  tone?: "neutral" | "ok" | "warn" | "urgent" | "progress" | "accent";
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
        tone === "neutral" && "bg-canvas text-ink-muted",
        tone === "ok" && "bg-accent-soft text-accent",
        tone === "warn" && "bg-amber-50 text-amber-800",
        tone === "urgent" && "bg-red-50 text-red-800",
        tone === "progress" && "bg-accent-soft text-ink",
        tone === "accent" && "bg-accent text-white"
      )}
    >
      {children}
    </span>
  );
}
