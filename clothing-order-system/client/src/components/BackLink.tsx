import { useLocation, useNavigate } from "react-router-dom";
import { t } from "@/lib/i18n";

/** The page a detail page belongs to: where Back goes when there is no history. */
const PARENTS: Array<[RegExp, (m: RegExpMatchArray) => [string, string]]> = [
  [/^\/orders\/new$/, () => ["/orders", "Orders"]],
  [/^\/orders\/groups\/[^/]+$/, () => ["/orders", "Orders"]],
  [/^\/orders\/([^/]+)\/edit$/, (m) => [`/orders/${m[1]}`, "Order"]],
  [/^\/orders\/[^/]+$/, () => ["/orders", "Orders"]],
  [/^\/garments\/[^/]+$/, () => ["/orders", "Orders"]],
  [/^\/customers\/[^/]+$/, () => ["/customers", "Customers"]],
  [/^\/staff\/[^/]+$/, () => ["/settings/staff", "Staff"]],
  [/^\/payroll\/(staff|makers)\/[^/]+$/, () => ["/payroll", "Payroll"]]
];

export function parentOf(pathname: string): [string, string] | null {
  for (const [re, make] of PARENTS) {
    const m = pathname.match(re);
    if (m) return make(m);
  }
  return null;
}

/**
 * One tap back to where you came from (or the list this page belongs to).
 * Shown on every page that is opened from a list.
 */
export function BackLink({ to, label, className = "" }: { to?: string; label?: string; className?: string }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const parent = to ? ([to, label || "Back"] as [string, string]) : parentOf(pathname);
  if (!parent) return null;
  const [path, name] = parent;
  const canGoBack = (window.history.state?.idx ?? 0) > 0;
  return (
    <button
      type="button"
      onClick={() => (canGoBack ? navigate(-1) : navigate(path))}
      className={`-ml-2 mb-1 inline-flex min-h-11 items-center gap-1 rounded-control px-2 text-sm font-semibold text-accent print:hidden ${className}`}
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="m15 5-7 7 7 7" />
      </svg>
      {t(name)}
    </button>
  );
}
