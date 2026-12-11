import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { apiJson, ApiError, describeApiError } from "@/lib/api";
import type { QueueItem } from "@/lib/types";
import { PRODUCTION_STAGES } from "@/lib/types";
import { formatMoney, shortOrderId, stageLabel } from "@/lib/format";
import { ErrorState, Skeleton, EmptyState } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { isFloorRole, canWriteOrders, isManagerRole } from "@/lib/roles";
import { useAuth } from "@/context/AuthContext";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import clsx from "clsx";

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
  workshop: {
    stages: Array<{ stage: string; count: number; late: number }>;
    toSend: number;
    away: number;
    needsWorker: number;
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

  const today = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{greeting(user?.name)}</h1>
          <p className="mt-1 text-sm text-ink-muted">
            {today}
            {data &&
              ` · ${plural(data.orders.open, "open order")} · ${data.orders.inProduction} in production · ${data.orders.notStarted} not started` +
                (data.orders.newToday ? ` · ${data.orders.newToday} new today` : "")}
          </p>
        </div>
        <div className="flex gap-2">
          {canWriteOrders(user?.role) && (
            <Link to="/orders/new">
              <Button variant={kind === "workshop" ? "secondary" : "primary"}>New order</Button>
            </Link>
          )}
          <Link to="/scan">
            <Button variant={kind === "workshop" ? "primary" : "secondary"}>Scan</Button>
          </Link>
        </div>
      </header>

      {err && !data ? (
        <ErrorState title="Overview unavailable" message={err} onRetry={load} />
      ) : !data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-72" />
        </div>
      ) : (
        <>
          <Pulse data={data} kind={kind} />
          {kind === "workshop" ? (
            <>
              <Workshop workshop={data.workshop} crew />
              <Attention rows={data.attention} />
            </>
          ) : kind === "front" ? (
            <Attention rows={data.attention} readyFirst />
          ) : (
            <>
              {data.money ? (
                <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
                  <Attention rows={data.attention} />
                  <Money money={data.money} />
                </div>
              ) : (
                <Attention rows={data.attention} />
              )}
              <Workshop workshop={data.workshop} crew={isManagerRole(user?.role)} />
            </>
          )}
        </>
      )}
    </div>
  );
}

/** Tiles that answer "are we OK?" at a glance (money only for the owner). */
function Pulse({ data, kind }: { data: Overview; kind: HomeKind }) {
  const { orders, money, workshop } = data;
  if (kind === "workshop") {
    return (
      <section aria-label="At a glance" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          to="/production"
          tone={orders.late ? "bad" : "good"}
          label="Late"
          value={orders.late ? plural(orders.late, "order") : "Nothing late"}
          note={orders.late ? "Past the due date, not finished" : "Every order is on time"}
        />
        <Tile
          to="/distribution"
          tone={workshop.needsWorker ? "warn" : "good"}
          label="Need a worker"
          value={workshop.needsWorker ? String(workshop.needsWorker) : "All covered"}
          note={workshop.needsWorker ? "garments waiting for a worker" : "Every garment has a worker"}
        />
        <Tile
          to="/off-site"
          tone={workshop.toSend ? "warn" : "neutral"}
          label="To send to makers"
          value={workshop.toSend ? String(workshop.toSend) : "Nothing to send"}
          note={workshop.toSend ? "garments to send — pick the maker" : "Nothing waiting to go out"}
        />
        <Tile
          to="/off-site"
          tone="neutral"
          label="Away at makers"
          value={workshop.away ? String(workshop.away) : "None away"}
          note={workshop.away ? "garments waiting to come back" : "Everything is in the workshop"}
        />
      </section>
    );
  }
  if (kind === "front") {
    return (
      <section aria-label="At a glance" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Tile
          to="/orders?lane=ready"
          tone={orders.ready ? "good" : "neutral"}
          label="Ready to hand over"
          value={plural(orders.ready, "order")}
          note={orders.ready ? "Finished — call the customer" : "Nothing waiting for pickup"}
        />
        <Tile
          to="/orders?lane=week"
          tone={orders.due ? "warn" : "neutral"}
          label="Due this week"
          value={plural(orders.due, "order")}
          note={orders.due ? "Customers coming soon" : "Nothing else due in the next 7 days"}
        />
        <Tile
          to="/orders?lane=overdue"
          tone={orders.late ? "bad" : "good"}
          label="Late"
          value={orders.late ? plural(orders.late, "order") : "Nothing late"}
          note={orders.late ? "Past the due date — let the customer know" : "Every order is on time"}
        />
      </section>
    );
  }
  return (
    <section aria-label="At a glance" className={clsx("grid gap-3", money ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-1 sm:grid-cols-3")}>
      <Tile
        to="/orders?lane=overdue"
        tone={orders.late ? "bad" : "good"}
        label="Late"
        value={orders.late ? plural(orders.late, "order") : "Nothing late"}
        note={orders.late ? "Past the due date, not finished" : "Every order is on time"}
      />
      <Tile
        to="/orders?lane=week"
        tone={orders.due ? "warn" : "neutral"}
        label="Due this week"
        value={plural(orders.due, "order")}
        note={orders.due ? "Not finished yet — keep them moving" : "Nothing else due in the next 7 days"}
      />
      <Tile
        to="/orders?lane=ready"
        tone={orders.ready ? "good" : "neutral"}
        label="Ready to hand over"
        value={plural(orders.ready, "order")}
        note={orders.ready ? "Finished — call the customer" : "Nothing waiting for pickup"}
      />
      {money && (
      <Tile
        to="/owed"
        tone={money.owed ? "warn" : "good"}
        label="To collect"
        value={formatMoney(money.owed)}
        note={
          money.owed
            ? `${plural(money.owedOrders, "order")}${money.owedAfterHandover ? ` · ${formatMoney(money.owedAfterHandover)} already handed over` : ""}`
            : "Everyone has paid"
        }
      />
      )}
    </section>
  );
}

const TONE = {
  bad: { bar: "bg-red-700", value: "text-red-800", bg: "bg-red-50/60" },
  warn: { bar: "bg-urgent", value: "text-ink", bg: "bg-amber-50/50" },
  good: { bar: "bg-accent", value: "text-ink", bg: "bg-surface" },
  neutral: { bar: "bg-line-strong", value: "text-ink", bg: "bg-surface" }
} as const;

function Tile({
  to,
  tone,
  label,
  value,
  note
}: {
  to: string;
  tone: keyof typeof TONE;
  label: string;
  value: string;
  note: string;
}) {
  const t = TONE[tone];
  return (
    <Link
      to={to}
      className={clsx("relative block overflow-hidden rounded-control border border-line px-4 py-3.5 transition hover:shadow-card", t.bg)}
    >
      <span className={clsx("absolute inset-y-0 left-0 w-1", t.bar)} aria-hidden />
      <p className="ui-label">{label}</p>
      <p className={clsx("mt-1 text-xl font-semibold tabular sm:text-2xl", t.value)}>{value}</p>
      <p className="mt-1 text-xs text-ink-muted">{note}</p>
    </Link>
  );
}

const STATE_TEXT: Record<string, string> = { late: "Late", ready: "Ready to hand over", due: "Due this week" };

function stateChip(r: Overview["attention"][number]) {
  if (r.state === "late") {
    const d = Math.abs(r.daysLeft ?? 0);
    return { text: d === 0 ? "Due today" : `${plural(d, "day")} late`, cls: "bg-red-50 text-red-800 ring-red-200" };
  }
  if (r.state === "ready") return { text: "Ready", cls: "bg-accent-soft text-accent ring-accent/20" };
  const d = r.daysLeft ?? 0;
  return {
    text: d <= 0 ? "Due today" : d === 1 ? "Due tomorrow" : `Due in ${d} days`,
    cls: "bg-amber-50 text-amber-900 ring-amber-200"
  };
}

/** One row per order: late first, then ready to hand over, then due soon. */
function Attention({ rows: all, readyFirst }: { rows: Overview["attention"]; readyFirst?: boolean }) {
  const LIMIT = 8;
  // The front desk starts with who can be handed their order.
  const rows = readyFirst ? [...all].sort((a, b) => Number(b.state === "ready") - Number(a.state === "ready")) : all;
  const shown = rows.slice(0, LIMIT);
  return (
    <section className="rounded-control border border-line bg-surface">
      <div className="flex items-baseline justify-between border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold text-ink">Needs attention</h2>
        <span className="text-xs text-ink-muted">{rows.length ? plural(rows.length, "order") : ""}</span>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-ink-muted">All clear — nothing late, due this week, or waiting for pickup.</p>
      ) : (
        <ul className="divide-y divide-line">
          {shown.map((r, i) => {
            const chip = stateChip(r);
            const head = i === 0 || shown[i - 1].state !== r.state;
            return (
              <li key={r.orderId}>
                {head && (
                  <p className="bg-canvas/60 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                    {STATE_TEXT[r.state]}
                  </p>
                )}
                <Link to={`/orders/${encodeURIComponent(r.orderId)}`} className="flex items-center gap-3 px-4 py-3 hover:bg-canvas">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">
                      {r.customer?.name || "—"}
                      <span className="ml-2 font-mono text-xs font-normal text-ink-muted">{shortOrderId(r.orderId)}</span>
                      {r.priority && r.priority.toLowerCase() !== "normal" && (
                        <span className="ml-2 text-[11px] font-semibold uppercase text-urgent">{r.priority}</span>
                      )}
                    </p>
                    <p className="text-xs text-ink-muted sm:truncate">
                      {r.state === "ready"
                        ? `${plural(r.garments, "garment")} finished`
                        : `${r.done} of ${plural(r.garments, "garment")} done${r.at ? ` · at ${stageLabel(r.at)}` : ""}`}
                      {r.balance > 0 && (
                        <span className={r.state === "ready" ? "font-medium text-urgent" : ""}> · {formatMoney(r.balance)} to pay</span>
                      )}
                      {r.state === "ready" && r.customer?.phone ? ` · ${r.customer.phone}` : ""}
                    </p>
                  </div>
                  <span className={clsx("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ring-1", chip.cls)}>{chip.text}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > LIMIT && (
        <Link to="/orders" className="block border-t border-line px-4 py-2.5 text-center text-xs font-semibold text-accent hover:bg-canvas">
          See all {rows.length} orders
        </Link>
      )}
    </section>
  );
}

function Money({ money }: { money: NonNullable<Overview["money"]> }) {
  const max = Math.max(1, ...money.weeks.map((w) => w.received));
  const diff = money.receivedThisWeek - money.receivedLastWeek;
  const pct = money.receivedLastWeek ? Math.round((diff / money.receivedLastWeek) * 100) : null;
  return (
    <section className="rounded-control border border-line bg-surface p-4">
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
                title={`Week of ${new Date(w.weekStart).toLocaleDateString(undefined, { month: "short", day: "numeric" })}: ${formatMoney(w.received)}`}
              >
                <div
                  className={clsx("w-full rounded-t-sm", last ? "bg-accent" : "bg-accent/35")}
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

/** `crew` = owner, admin or manager: they get the links, chips and worker load. */
function Workshop({ workshop, crew }: { workshop: Overview["workshop"]; crew: boolean }) {
  const max = Math.max(1, ...workshop.stages.map((s) => s.count));
  const busiest = [...workshop.stages].sort((a, b) => b.count - a.count)[0];
  const order = PRODUCTION_STAGES as readonly string[];
  const stages = [...workshop.stages].sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage));
  const workers = workshop.workers.filter((w) => w.working + w.next > 0);
  const idle = workshop.workers.filter((w) => w.working + w.next === 0);
  return (
    <section className={clsx("grid gap-4", crew && "lg:grid-cols-[1.35fr_1fr]")}>
      <div className="rounded-control border border-line bg-surface p-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold text-ink">Workshop</h2>
          {crew && (
            <Link to="/production" className="text-xs font-semibold text-accent">
              Open floor
            </Link>
          )}
        </div>
        <p className="mt-0.5 text-xs text-ink-muted">
          Garments at each step{busiest && busiest.count ? ` — most are at ${stageLabel(busiest.stage)}` : ""}.
        </p>
        {stages.length === 0 ? (
          <p className="mt-6 text-sm text-ink-muted">No garments in the workshop.</p>
        ) : (
          <ul className="mt-4 space-y-2.5">
            {stages.map((s) => (
              <li key={s.stage} className="flex items-center gap-3">
                <span className="w-32 shrink-0 truncate text-sm text-ink">{stageLabel(s.stage)}</span>
                <div className="flex h-2.5 flex-1 overflow-hidden rounded-full bg-canvas">
                  <div className="h-full bg-red-700/80" style={{ width: `${(s.late / max) * 100}%` }} />
                  <div className="h-full bg-accent" style={{ width: `${((s.count - s.late) / max) * 100}%` }} />
                </div>
                <span className="w-16 shrink-0 text-right text-xs tabular text-ink-muted">
                  {s.count}
                  {s.late ? <span className="text-red-800"> · {s.late} late</span> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
        {crew && (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
            <Chip to="/off-site" n={workshop.toSend} text="to send to makers" strong={workshop.toSend > 0} />
            <Chip to="/off-site" n={workshop.away} text="away at makers" />
            <Chip to="/distribution" n={workshop.needsWorker} text="need a worker" strong={workshop.needsWorker > 0} />
          </div>
        )}
      </div>

      {crew && (
      <div className="rounded-control border border-line bg-surface p-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold text-ink">Workers</h2>
          <Link to="/distribution" className="text-xs font-semibold text-accent">
            Assign
          </Link>
        </div>
        <p className="mt-0.5 text-xs text-ink-muted">What each person has in hand and what comes to them next.</p>
        {workers.length === 0 ? (
          <p className="mt-6 text-sm text-ink-muted">Nobody has work right now.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {workers.slice(0, 8).map((w) => (
              <li key={w._id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <Link to={`/staff/${w._id}`} className="truncate font-medium text-ink hover:text-accent">
                  {w.name}
                </Link>
                <span className="shrink-0 text-xs tabular text-ink-muted">
                  {w.working ? `${w.working} in hand` : "nothing in hand"} · {w.next} next
                  {w.late ? <span className="font-semibold text-red-800"> · {w.late} late</span> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
        {idle.length > 0 && (
          <p className="mt-3 text-xs text-ink-muted">Free: {idle.map((w) => w.name).join(", ")}</p>
        )}
      </div>
      )}
    </section>
  );
}

function Chip({ to, n, text, strong }: { to: string; n: number; text: string; strong?: boolean }) {
  return (
    <Link
      to={to}
      className={clsx(
        "rounded-full px-3 py-1 text-xs ring-1",
        strong ? "bg-amber-50 font-semibold text-amber-900 ring-amber-200" : "bg-canvas text-ink-muted ring-line"
      )}
    >
      {n} {text}
    </Link>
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
        <ul className="divide-y divide-line overflow-hidden border border-line bg-surface">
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
    <div className="border border-line bg-surface px-3 py-2.5">
      <p className="ui-label">{label}</p>
      <p className={clsx("mt-1 text-xl font-semibold tabular", tone === "urgent" ? "text-red-700" : "text-ink")}>
        {value}
      </p>
    </div>
  );
}
