import { NavIcon } from "@/components/Layout/NavIcon";
import { dateLocale } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { apiJson, ApiError, describeApiError } from "@/lib/api";
import type { QueueItem, UserRole } from "@/lib/types";
import { PRODUCTION_STAGES } from "@/lib/types";
import { formatDate, formatMoney, shortOrderId, stageLabel, typeName } from "@/lib/format";
import { ErrorState, Skeleton, EmptyState } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { isFloorRole, canSee, canWriteOrders, isManagerRole } from "@/lib/roles";
import { useAuth } from "@/context/AuthContext";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import clsx from "clsx";
import { StageIcon } from "@/components/StageIcon";
import { TibebBand } from "@/components/TibebBand";
import { useCountUp } from "@/lib/motion";

export function DashboardPage() {
  const { user } = useAuth();
  if (isFloorRole(user?.role)) return <FloorDashboard />;
  return <OfficeDashboard />;
}

type OrderState = "late" | "due" | "ready" | "in_production" | "not_started";

interface Overview {
  orders: { open: number; late: number; due: number; ready: number; inProduction: number; notStarted: number; newToday: number };
  /** Null unless the login sees business totals (the owner). */
  money: {
    receivedToday: number;
    receivedThisWeek: number;
    receivedLastWeek: number;
    receivedThisMonth: number;
    owed: number;
    owedOrders: number;
    owedAfterHandover: number;
    oldestOwed: { orderId: string; customerName: string; balance: number; days: number } | null;
    newOrdersThisWeek: number;
    newOrderValueThisWeek: number;
    weeks: Array<{ weekStart: string; received: number; orderValue: number }>;
  } | null;
  attention: Array<{
    orderId: string;
    state: OrderState;
    priority?: string;
    dueDate: string | null;
    daysLeft: number | null;
    customer: { _id: string; name: string; phone?: string; trusted?: boolean } | null;
    garments: number;
    done: number;
    given: number;
    balance: number;
    at: string | null;
  }>;
  fittings?: Array<{ orderId: string; customerName: string; phone: string; date: string }>;
  waiting?: Array<{ itemId: string; orderId: string; customerName: string; clothingType: string; waitingFor: string }>;
  workload?: { weeks: Array<{ weekStart: string; garments: number }>; perWeek: number };
  workshop: {
    stages: Array<{ stage: string; count: number; late: number }>;
    withManager?: number;
    toSend: number;
    away: number;
    needsWorker: number;
    /** Out with a maker and late back, or with the order nearly due. */
    makers?: Array<{
      key: string;
      orderId: string;
      customerName: string;
      clothingType: string;
      handlerName: string;
      handlerPhone: string;
      expectedReturnAt: string | null;
      orderDue: string | null;
      overdue: boolean;
    }>;
    workers: Array<{ _id: string; name: string; working: number; next: number; late: number }>;
  };
}

function greeting(name?: string) {
  const h = new Date().getHours();
  const hi = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  return `${hi}, ${name?.split(" ")[0] || "there"}`;
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Each login lands on its own home:
 *  - owner, admin → the whole business (orders, money for the owner, workshop)
 *  - manager      → the workshop: who needs a worker, what goes to makers, who is busy
 *  - staff        → the front desk: who to hand over to or call, no workshop internals
 */
type HomeKind = "office" | "workshop" | "front";
function homeKind(role?: string): HomeKind {
  if (role === "manager") return "workshop";
  if (role === "reception") return "front";
  return "office";
}

function OfficeDashboard() {
  const { user } = useAuth();
  const kind = homeKind(user?.role);
  const [data, setData] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const hydrated = useRef(false);

  const load = useCallback(async () => {
    try {
      const d = await apiJson<Overview>("/api/dashboard/overview");
      hydrated.current = true;
      setData(d);
      setErr(null);
    } catch (e) {
      if (!hydrated.current) setErr(describeApiError(e, "Could not load the overview (/api/dashboard/overview)"));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useLiveRefresh(load, 30000);

  const today = new Date().toLocaleDateString(dateLocale, { weekday: "long", month: "long", day: "numeric" });

  return (
    <div className="space-y-6">
      <header className="rise relative overflow-hidden rounded-2xl bg-accent-hover px-5 pb-10 pt-5 text-white shadow-lift">
        <StageIcon stage="SHOWROOM" className="absolute -right-5 -top-7 h-36 w-36 opacity-[0.12]" />
        <h1 className="relative text-2xl font-semibold tracking-tight">{greeting(user?.name)}</h1>
        <p className="relative mt-1 text-sm text-white/80">{today}</p>
        <TibebBand thin className="absolute inset-x-0 bottom-1.5 h-5 w-full text-canvas opacity-25" />
      </header>

      <QuickActions role={user?.role} />

      {err && !data ? (
        <ErrorState title="Overview unavailable" message={err} onRetry={load} />
      ) : !data ? (
        <div className="space-y-4">
          <Skeleton className="h-72" />
          <Skeleton className="h-52" />
        </div>
      ) : (
        <>
          <Health data={data} readyFirst={kind === "front"} />
          {kind !== "front" && <Pipeline workshop={data.workshop} />}
          <div className={clsx("grid items-start gap-4", data.money && "xl:grid-cols-[1.6fr_1fr]")}>
            <Workload workload={data.workload} />
            {data.money && <Money money={data.money} />}
          </div>
          {(kind === "workshop" || isManagerRole(user?.role)) && <Crew workers={data.workshop.workers} />}
        </>
      )}
    </div>
  );
}

/** The everyday jobs, one tap away, each with its drawing. */
function QuickActions({ role }: { role?: UserRole }) {
  const actions = [
    { to: "/orders/new", label: "New order", icon: "orders" as const, show: canWriteOrders(role) },
    { to: "/scan", label: "Scan", icon: "scan" as const, show: true },
    { to: "/customers", label: "Find customer", icon: "customers" as const, show: canSee(role, "customers") },
    { to: "/labels", label: "Print labels", icon: "labels" as const, show: canSee(role, "labels") }
  ].filter((a) => a.show);
  // The workshop scans first; everyone else starts by taking an order.
  if (role === "manager") actions.sort((a, b) => Number(b.to === "/scan") - Number(a.to === "/scan"));
  return (
    <nav aria-label="Quick actions" className="grid grid-cols-4 gap-2">
      {actions.map((a, i) => (
        <Link
          key={a.to}
          to={a.to}
          style={{ animationDelay: `${60 + i * 45}ms` }}
          className={clsx(
            "flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl rise border px-1 py-3 text-center text-xs font-semibold shadow-card transition active:scale-95 sm:flex-row sm:gap-2.5 sm:text-sm",
            i === 0 ? "border-accent bg-accent text-white" : "border-line bg-surface text-ink hover:bg-accent-soft"
          )}
        >
          <NavIcon name={a.icon} className="h-6 w-6" />
          {a.label}
        </Link>
      ))}
    </nav>
  );
}

type Row = {
  key: string;
  to: string;
  title: string;
  detail: string;
  tag?: string;
  tone?: "bad" | "warn" | "good";
  phone?: string;
  /** Share of the order's garments that are done. */
  progress?: number;
};

const TAG = {
  bad: "bg-red-50 text-red-800 ring-red-200",
  warn: "bg-amber-50 text-amber-900 ring-amber-200",
  good: "bg-accent-soft text-accent ring-accent/20"
} as const;

function orderRow(r: Overview["attention"][number]): Row {
  const days = Math.abs(r.daysLeft ?? 0);
  const made = r.state === "ready" ? `${plural(r.garments, "garment")} finished` : `${r.done} of ${r.garments} done${r.at ? `, now at ${stageLabel(r.at).toLowerCase()}` : ""}`;
  const rush = r.priority && r.priority.toLowerCase() !== "normal" ? `${r.priority.charAt(0)}${r.priority.slice(1).toLowerCase()}. ` : "";
  return {
    key: r.orderId,
    to: `/orders/${encodeURIComponent(r.orderId)}`,
    title: r.customer?.name || shortOrderId(r.orderId),
    detail: `${rush}${made}${r.balance > 0 ? `. ${formatMoney(r.balance)} to pay` : ""}`,
    tag:
      r.state === "ready"
        ? "Ready"
        : r.state === "late"
          ? days ? `${plural(days, "day")} late` : "Due today"
          : (r.daysLeft ?? 0) <= 0 ? "Due today" : r.daysLeft === 1 ? "Tomorrow" : `In ${r.daysLeft} days`,
    tone: r.state === "ready" ? "good" : r.state === "late" ? "bad" : "warn",
    phone: r.customer?.phone,
    progress: r.state === "ready" ? 1 : r.done / Math.max(1, r.garments)
  };
}

const CARD = "ui-card rise p-5";

type Slice = { id: string; label: string; n: number; color: string };

/** The open orders as one ring: how much of the work is in trouble, at a glance. */
function Ring({ slices, total, picked, onPick }: { slices: Slice[]; total: number; picked: string; onPick: (id: string) => void }) {
  const R = 70;
  const C = 2 * Math.PI * R;
  const shown = slices.filter((x) => x.n > 0);
  const gap = shown.length > 1 ? 3 : 0;
  let at = 0;
  const counted = useCountUp(total);
  return (
    <div className="relative mx-auto h-48 w-48 shrink-0">
      <svg viewBox="0 0 180 180" className="h-full w-full -rotate-90" role="img" aria-label={slices.map((x) => `${x.n} ${x.label}`).join(", ")}>
        <circle cx="90" cy="90" r={R} fill="none" strokeWidth="22" className="stroke-canvas" />
        {shown.map((x) => {
          const len = (x.n / Math.max(1, total)) * C;
          const start = at;
          at += len;
          return (
            <circle
              key={x.id}
              cx="90"
              cy="90"
              r={R}
              fill="none"
              stroke={x.color}
              strokeWidth={picked === x.id ? 28 : 22}
              strokeDasharray={`${Math.max(1, len - gap)} ${C}`}
              strokeDashoffset={-start}
              className="ring-in cursor-pointer transition-[stroke-width]"
              onClick={() => onPick(x.id)}
            >
              <title>{`${x.label}: ${x.n}`}</title>
            </circle>
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-4xl font-semibold tabular text-ink">{counted}</span>
        <span className="text-sm text-ink-muted">open orders</span>
      </div>
    </div>
  );
}

const initials = (name: string) =>
  name
    .split(" ")
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join("")
    .toUpperCase();

/** The ring says how things stand; tapping a part of it shows who is in that part. */
function Health({ data, readyFirst }: { data: Overview; readyFirst?: boolean }) {
  const orders = (state: OrderState) => data.attention.filter((r) => r.state === state).map(orderRow);
  const late = {
    id: "late", label: "Late orders", hint: "Past the due date. Finish these first and tell the customer.",
    empty: "No order is late.", rows: orders("late"), tone: "text-red-800"
  };
  const ready = {
    id: "ready", label: "Ready to collect", hint: "Finished. Call the customer to pick up.",
    empty: "Nothing is waiting for pickup.", rows: orders("ready"), tone: "text-accent"
  };
  const tabs = [
    ...(readyFirst ? [ready, late] : [late, ready]),
    {
      id: "due", label: "Due this week", hint: "Due in the next 7 days and not finished.",
      empty: "Nothing else is due this week.", rows: orders("due"), tone: "text-ink"
    },
    {
      id: "makers", label: "Call the maker", hint: "Late coming back, or still out when the order is nearly due.",
      empty: "", tone: "text-red-800",
      rows: (data.workshop.makers || []).map((m): Row => ({
        key: m.key,
        to: `/orders/${encodeURIComponent(m.orderId)}`,
        title: m.handlerName || "Maker not named",
        detail: `Has the ${typeName(m.clothingType).toLowerCase()} for ${m.customerName || "the shop"}. ${m.expectedReturnAt ? `Due back ${formatDate(m.expectedReturnAt)}` : "No return date"}${m.orderDue ? `, order due ${formatDate(m.orderDue)}` : ""}.`,
        tag: m.overdue ? "Late back" : "At risk",
        tone: m.overdue ? "bad" : "warn",
        phone: m.handlerPhone
      }))
    },
    {
      id: "fittings", label: "Fittings", hint: "Customers coming to try on in the next 7 days.",
      empty: "", tone: "text-ink",
      rows: (data.fittings || []).map((f): Row => ({
        key: f.orderId, to: `/orders/${encodeURIComponent(f.orderId)}`, title: f.customerName, detail: `Fitting on ${formatDate(f.date)}`, phone: f.phone
      }))
    },
    {
      id: "waiting", label: "Waiting for material", hint: "Held up until something arrives.",
      empty: "", tone: "text-ink",
      rows: (data.waiting || []).map((w): Row => ({
        key: w.itemId, to: `/garments/${encodeURIComponent(w.itemId)}`, title: w.customerName,
        detail: `${typeName(w.clothingType)} needs ${w.waitingFor}`
      }))
    }
  ].filter((t) => t.rows.length || t.empty);

  const count = (id: string) => tabs.find((x) => x.id === id)?.rows.length || 0;
  const total = data.orders.open;
  const slices: Slice[] = [
    { id: "late", label: "Late", n: count("late"), color: "#B42318" },
    { id: "due", label: "Due this week", n: count("due"), color: "#D08A1E" },
    { id: "ready", label: "Ready to collect", n: count("ready"), color: "#3E5C48" },
    { id: "rest", label: "On time", n: Math.max(0, total - count("late") - count("due") - count("ready")), color: "#D4CBBC" }
  ];
  const extras = tabs.filter((x) => ["makers", "fittings", "waiting"].includes(x.id));

  const [picked, setPicked] = useState("");
  const [all, setAll] = useState(false);
  const open = tabs.find((x) => x.id === picked) || tabs.find((x) => x.rows.length) || tabs[0];
  const pick = (id: string) => {
    if (id === "rest") return;
    setPicked(id);
    setAll(false);
  };
  const LIMIT = 4;

  return (
    <section aria-label="How the orders stand" className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className={clsx(CARD, "space-y-5")}>
        <div className="flex flex-col items-center gap-5 sm:flex-row lg:flex-col 2xl:flex-row">
          <Ring slices={slices} total={total} picked={open.id} onPick={pick} />
          <ul className="w-full space-y-1">
            {slices.map((x) => (
              <li key={x.id}>
                <button
                  type="button"
                  disabled={x.id === "rest"}
                  aria-pressed={open.id === x.id}
                  onClick={() => pick(x.id)}
                  className={clsx("flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-left", open.id === x.id ? "bg-canvas" : x.id !== "rest" && "hover:bg-canvas")}
                >
                  <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ background: x.color }} />
                  <span className="min-w-0 flex-1 text-sm text-ink">{x.label}</span>
                  <span className="text-lg font-semibold tabular text-ink">{x.n}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        {extras.length > 0 && (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-2 border-t border-line pt-4">
            {extras.map((x) => (
              <button
                key={x.id}
                type="button"
                aria-pressed={open.id === x.id}
                onClick={() => pick(x.id)}
                className={clsx("rounded-xl px-3 py-3 text-left", open.id === x.id ? "bg-accent-soft ring-1 ring-accent" : "bg-canvas hover:bg-accent-soft")}
              >
                <span className="flex items-center gap-2 text-ink">
                  <StageIcon stage={x.id === "makers" ? "OFF_SITE" : x.id === "fittings" ? "FINAL_SEWING" : "DESIGN"} className="h-5 w-5" />
                  <span className="text-2xl font-semibold tabular">{x.rows.length}</span>
                </span>
                <span className="mt-1 block text-xs text-ink-muted">{x.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className={CARD}>
        <h2 className="text-base font-semibold text-ink">{open.label}</h2>
        <p className="max-sm:hidden text-sm text-ink-muted">{open.hint}</p>
        {open.rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-muted">{open.empty}</p>
        ) : (
          <ul className="mt-3 space-y-1">
            {(all ? open.rows : open.rows.slice(0, LIMIT)).map((r) => (
              <li key={r.key} className="flex items-center gap-3">
                <Link to={r.to} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 hover:bg-canvas">
                  <span aria-hidden className={clsx("flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold ring-1", TAG[r.tone || "good"])}>
                    {initials(r.title)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center justify-between gap-x-2">
                      <span className="truncate text-sm font-semibold text-ink">{r.title}</span>
                      {r.tag && <span className="text-xs font-semibold text-ink">{r.tag}</span>}
                    </span>
                    {r.progress !== undefined && (
                      <span aria-hidden className="my-1 block h-1.5 overflow-hidden rounded-full bg-canvas">
                        <span className="grow-x block h-full rounded-full bg-accent" style={{ width: `${r.progress * 100}%` }} />
                      </span>
                    )}
                    <span className="block text-xs text-ink-muted">{r.detail}</span>
                  </span>
                </Link>
                {r.phone && (
                  <a href={`tel:${r.phone}`} aria-label={`Call ${r.title}`} className="inline-flex min-h-11 shrink-0 items-center rounded-control border border-line px-3 text-sm font-semibold text-accent hover:bg-accent-soft">
                    Call
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
        {open.rows.length > LIMIT && (
          <button type="button" onClick={() => setAll((v) => !v)} className="mt-2 min-h-11 w-full rounded-control text-sm font-semibold text-accent hover:bg-canvas">
            {all ? "Show fewer" : `Show all ${open.rows.length}`}
          </button>
        )}
      </div>
    </section>
  );
}

/** The workshop as the path a garment takes: how many are standing at each step. */
function Pipeline({ workshop }: { workshop: Overview["workshop"] }) {
  const order = PRODUCTION_STAGES as readonly string[];
  const at = new Map(workshop.stages.map((x) => [x.stage, x]));
  const steps = ["SEWING_CUTTING", "DESIGN", "EMBROIDERY", "FINAL_SEWING", "FINISHING"];
  for (const x of workshop.stages) if (!steps.includes(x.stage) && x.stage !== "OFF_SITE") steps.push(x.stage);
  steps.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const most = Math.max(1, ...steps.map((x) => at.get(x)?.count || 0));
  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-ink">Where the garments are</h2>
        <Link to="/production" className="text-sm font-semibold text-accent">
          Open floor
        </Link>
      </div>
      <p className="max-sm:hidden text-sm text-ink-muted">A bigger circle holds more work. Red is the part that is late.</p>
      {Boolean(workshop.withManager) && (
        <Link to="/production" className="mt-3 flex items-center gap-3 rounded-xl bg-accent px-4 py-3 text-white">
          <span className="text-3xl font-semibold tabular">{workshop.withManager}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">With the manager</span>
            <span className="max-sm:hidden block text-xs text-white/80">Not at a work station or with a worker.</span>
          </span>
          <span aria-hidden>›</span>
        </Link>
      )}
      <ol className="mt-4 grid grid-cols-3 items-start gap-y-3 pb-1 sm:flex sm:overflow-x-auto">
        {steps.map((step, i) => {
          const n = at.get(step)?.count || 0;
          const late = at.get(step)?.late || 0;
          const size = n ? 56 + Math.round((n / most) * 32) : 48;
          return (
            <li key={step} className="relative flex flex-col items-center text-center sm:min-w-[6.5rem] sm:flex-1">
              {i > 0 && <span aria-hidden className="absolute right-1/2 top-11 hidden h-0.5 w-full bg-line sm:block" />}
              <div className="relative z-10 flex h-[5.5rem] items-center">
                <div
                  className="flex items-center justify-center rounded-full p-[5px]"
                  style={{ width: size, height: size, background: n ? `conic-gradient(#B42318 ${(late / n) * 360}deg, #3E5C48 0deg)` : "#E4DDD2" }}
                >
                  <span className={clsx("flex h-full w-full items-center justify-center rounded-full bg-surface", n ? "text-ink" : "text-ink-faint")}>
                    <StageIcon stage={step} className="h-6 w-6" />
                  </span>
                </div>
              </div>
              <span className={clsx("text-2xl font-semibold tabular", n ? "text-ink" : "text-ink-faint")}>{n}</span>
              <span className="text-xs text-ink-muted">{stageLabel(step)}</span>
              {late > 0 && <span className="text-xs font-semibold text-red-800">{late} late</span>}
            </li>
          );
        })}
      </ol>
      <div className="mt-4 grid gap-2 border-t border-line pt-4 sm:grid-cols-3">
        {[
          { to: "/distribution", n: workshop.needsWorker, text: "need a worker", stage: "RECEIVED" },
          { to: "/off-site", n: workshop.toSend, text: "to send to makers", stage: "OFF_SITE" },
          { to: "/off-site", n: workshop.away, text: "away at makers", stage: "OFF_SITE" }
        ].map((x) => (
          <Link key={x.text} to={x.to} className="flex items-center gap-3 rounded-xl bg-canvas px-3 py-2.5 hover:bg-accent-soft">
            <StageIcon stage={x.stage} className="h-5 w-5 text-ink-muted" />
            <span className="text-xl font-semibold tabular text-ink">{x.n}</span>
            <span className="text-sm text-ink-muted">{x.text}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** Columns of what is due each week, against the line of what the shop usually finishes. */
function Workload({ workload }: { workload: Overview["workload"] }) {
  if (!workload) return null;
  const { weeks, perWeek } = workload;
  const max = Math.max(1, perWeek, ...weeks.map((w) => w.garments));
  const H = 140;
  return (
    <section className={CARD}>
      <h2 className="text-base font-semibold text-ink">Coming up</h2>
      <p className="max-sm:hidden text-sm text-ink-muted">
        {perWeek ? `Garments due each week. The dashed line is what you usually finish (${perWeek}).` : "Garments due each week."}
      </p>
      <div className="relative mt-4">
        {perWeek > 0 && <div aria-hidden className="absolute inset-x-0 z-10 border-t-2 border-dashed border-ink-faint" style={{ top: 20 + H - (perWeek / max) * H }} />}
        <ul className="grid grid-cols-6 gap-2">
          {weeks.map((w, i) => {
            const heavy = perWeek > 0 && w.garments > perWeek;
            const label = i === 0 ? "Now" : new Date(w.weekStart).toLocaleDateString(dateLocale, { month: "short", day: "numeric" });
            return (
              <li key={w.weekStart} title={`Week of ${formatDate(w.weekStart)}: ${w.garments} due${heavy ? ", more than usual" : ""}`} className="flex flex-col items-center">
                <div className="flex flex-col items-center justify-end" style={{ height: 20 + H }}>
                  <span className={clsx("h-5 text-sm font-semibold tabular", heavy ? "text-red-800" : "text-ink")}>{w.garments}</span>
                  <span className={clsx("grow-y w-6 rounded-t-md", heavy ? "bg-[#B42318]" : "bg-accent")} style={{ height: (w.garments / max) * H, animationDelay: `${i * 60}ms` }} />
                </div>
                <span className="mt-1.5 w-full border-t border-line pt-1 text-center text-xs text-ink-muted">{label}</span>
              </li>
            );
          })}
        </ul>
      </div>
      {perWeek > 0 && weeks.some((w) => w.garments > perWeek) && <p className="mt-2 text-xs font-semibold text-red-800">Red weeks hold more than you usually finish.</p>}
    </section>
  );
}

function Money({ money }: { money: NonNullable<Overview["money"]> }) {
  const max = Math.max(1, ...money.weeks.map((w) => w.received));
  const diff = money.receivedThisWeek - money.receivedLastWeek;
  const pct = money.receivedLastWeek ? Math.round((diff / money.receivedLastWeek) * 100) : null;
  return (
    <section className={CARD}>
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold text-ink">Money in</h2>
        <Link to="/owed" className="text-xs font-semibold text-accent">
          Who owes
        </Link>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2">
        <div>
          <p className="ui-label">This week</p>
          <p className="text-2xl font-semibold tabular text-ink">{formatMoney(money.receivedThisWeek)}</p>
          <p className={clsx("text-xs", diff < 0 ? "text-urgent" : "text-ink-muted")}>
            {pct == null
              ? `Last week ${formatMoney(money.receivedLastWeek)}`
              : `${diff >= 0 ? "▲" : "▼"} ${Math.abs(pct)}% vs last week (${formatMoney(money.receivedLastWeek)})`}
          </p>
        </div>
        <div>
          <p className="ui-label">Today</p>
          <p className="text-lg font-semibold tabular text-ink">{formatMoney(money.receivedToday)}</p>
        </div>
        <div>
          <p className="ui-label">This month</p>
          <p className="text-lg font-semibold tabular text-ink">{formatMoney(money.receivedThisMonth)}</p>
        </div>
      </div>

      <div className="mt-4" aria-label="Cash received per week, last 8 weeks">
        <div className="flex h-20 items-end gap-1.5">
          {money.weeks.map((w, i) => {
            const last = i === money.weeks.length - 1;
            return (
              <div
                key={w.weekStart}
                className="group relative flex-1"
                title={`Week of ${new Date(w.weekStart).toLocaleDateString(dateLocale, { month: "short", day: "numeric" })}: ${formatMoney(w.received)}`}
              >
                <div
                  className={clsx("grow-y w-full rounded-t-sm", last ? "bg-accent" : "bg-accent/35")}
                  style={{ height: `${Math.max(2, (w.received / max) * 80)}px` }}
                />
              </div>
            );
          })}
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-ink-faint">
          <span>8 weeks ago</span>
          <span>This week</span>
        </div>
      </div>

      <dl className="mt-4 space-y-1.5 border-t border-line pt-3 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-ink-muted">New orders this week</dt>
          <dd className="tabular text-ink">
            {money.newOrdersThisWeek} · {formatMoney(money.newOrderValueThisWeek)}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-ink-muted">Still to collect</dt>
          <dd className="tabular font-medium text-ink">{formatMoney(money.owed)}</dd>
        </div>
        {money.oldestOwed && (
          <div className="flex justify-between gap-3">
            <dt className="text-ink-muted">Oldest unpaid</dt>
            <dd className="truncate text-right text-ink">
              <Link to={`/orders/${encodeURIComponent(money.oldestOwed.orderId)}`} className="hover:text-accent">
                {money.oldestOwed.customerName} · {formatMoney(money.oldestOwed.balance)} · {money.oldestOwed.days}d
              </Link>
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}

/** Each person's pile as a bar, so a heavy or empty pile stands out. */
function Crew({ workers }: { workers: Overview["workshop"]["workers"] }) {
  if (!workers.length) return null;
  const max = Math.max(1, ...workers.map((w) => w.working + w.next));
  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-ink">Who has how much</h2>
        <Link to="/distribution" className="text-sm font-semibold text-accent">
          Assign
        </Link>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
        <span><span aria-hidden className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-accent" />In hand</span>
        <span><span aria-hidden className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-[#9DB3A4]" />Next</span>
      </p>
      <ul className="mt-3 grid gap-x-8 gap-y-2 md:grid-cols-2">
        {workers.map((w) => (
          <li key={w._id}>
            <Link to={`/staff/${w._id}`} className="flex min-h-9 items-center gap-3 hover:text-accent">
              <span className="w-28 shrink-0 truncate text-sm text-ink">{w.name}</span>
              <span className="grow-x flex h-3 flex-1 gap-0.5" aria-hidden>
                <span className="rounded-sm bg-accent" style={{ width: `${(w.working / max) * 100}%` }} />
                <span className="rounded-sm bg-[#9DB3A4]" style={{ width: `${(w.next / max) * 100}%` }} />
              </span>
              <span className="w-28 shrink-0 text-right text-xs tabular text-ink-muted">
                {w.working + w.next ? `${w.working} + ${w.next}` : "Free"}
                {w.late ? <span className="font-semibold text-red-800"> · {w.late} late</span> : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function FloorDashboard() {
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [stages, setStages] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const hydrated = useRef(false);

  const load = useCallback(async () => {
    try {
      const data = await apiJson<{ stages: string[]; items: QueueItem[] }>("/api/production/floor");
      hydrated.current = true;
      setItems(data.items || []);
      setStages(data.stages || []);
      setErr(null);
    } catch (e) {
      if (!hydrated.current) {
        setErr(e instanceof ApiError ? e.message : "Network error loading /api/production/floor");
      }
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useLiveRefresh(load, 15000);

  if (err && !items) {
    return <ErrorState title="Could not load your stage" message={err} onRetry={() => load()} />;
  }
  if (!items) return <Skeleton className="h-40" />;

  const dueToday = items.filter((i) => i.daysRemaining != null && i.daysRemaining < 1 && !i.overdue);
  const overdue = items.filter((i) => i.overdue);
  const inProgress = items.filter((i) => i.boardStatus === "in_progress");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-ink">My stage</h1>
        <p className="mt-1 text-sm text-ink-muted">
          {stages.length
            ? `Work in ${stages.map(stageLabel).join(" · ")}. Scan to check in or check out.`
            : "Assigned production for your role."}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Metric label="In progress" value={inProgress.length} />
        <Metric label="Due today" value={dueToday.length} />
        <Metric label="Overdue" value={overdue.length} tone={overdue.length ? "urgent" : undefined} />
      </div>
      <Link to="/scan">
        <Button size="lg">Open scanner</Button>
      </Link>
      {items.length === 0 ? (
        <EmptyState title="No garments in your stage" body="When work is assigned here, it will show up on this list." />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {items.map((row) => (
            <li key={row.itemId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-ink">
                  {row.customer?.name || "—"} · {row.clothingType}
                </p>
                <p className="text-xs font-mono text-ink-muted">{row.barcodeValue}</p>
              </div>
              <Link to={`/scan?barcode=${encodeURIComponent(row.barcodeValue)}`} className="text-xs font-semibold text-accent">
                Scan
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Metric({
  label,
  value,
  tone
}: {
  label: string;
  value: number | string;
  tone?: "urgent";
}) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-3 py-2.5">
      <p className="ui-label">{label}</p>
      <p className={clsx("mt-1 text-xl font-semibold tabular", tone === "urgent" ? "text-red-700" : "text-ink")}>
        {value}
      </p>
    </div>
  );
}
