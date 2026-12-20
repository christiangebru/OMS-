import { useEffect, useState, useCallback, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { apiJson, describeApiError } from "@/lib/api";
import type { PlanStep, ProductionQueue, QueueItem, Staff } from "@/lib/types";
import { daysLabel } from "@/lib/format";
import { PageHeader, EmptyState, ErrorState, Skeleton } from "@/components/ui/PageHeader";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useToast } from "@/context/ToastContext";
import { unplannedSteps } from "@/components/WorkerPlan";
import { StepDiagram, WorkerPicker, canChange, shortStage } from "@/components/StepDiagram";
import { DuePill } from "@/components/StageChip";
import { itemCode } from "@/lib/boardGroups";
import clsx from "clsx";
import { typeName } from "@/lib/format";

type Filter = "all" | "missing" | "late";

/**
 * Assign: every garment's worker plan. Each step gets a worker automatically
 * (when the order is made and when it is received); change one here if
 * needed. The scanner always uses this plan.
 */
export function DistributionPage() {
  const { push } = useToast();
  const [params] = useSearchParams();
  const [board, setBoard] = useState<ProductionQueue | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState(params.get("q") || "");
  const [busy, setBusy] = useState<string | null>(null);
  // The step being changed: the worker list is open for it.
  const [picking, setPicking] = useState<{ row: QueueItem; step: PlanStep } | null>(null);
  const hydrated = useRef(false);
  const filledOnce = useRef(false);

  const load = useCallback(async () => {
    try {
      const [data, workers] = await Promise.all([
        apiJson<ProductionQueue>("/api/production/queue?lite=1"),
        apiJson<Staff[]>("/api/staff?includeInactive=false")
      ]);
      hydrated.current = true;
      setBoard(data);
      setStaff(workers);
      setErr(null);
      // Garments from before plans existed (or a new skill on the team): fill
      // the gaps once, automatically.
      if (!filledOnce.current) {
        filledOnce.current = true;
        const gaps = data.items.filter((r) => unplannedSteps(r.plan, workers).length).map((r) => r.itemId);
        if (gaps.length) {
          const res = await apiJson<{ filled: number }>("/api/production/auto-plan", {
            method: "POST",
            body: JSON.stringify({ itemIds: gaps })
          });
          if (res.filled) setBoard(await apiJson<ProductionQueue>("/api/production/queue?lite=1"));
        }
      }
    } catch (e) {
      if (!hydrated.current) setErr(describeApiError(e, "Could not load"));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useLiveRefresh(load, 20000);

  const garments = board
    ? board.items
        .filter((r) => r.itemKind !== "part" && r.place !== "done" && r.plan && r.plan.some((s) => s.state !== "done"))
        .sort(urgent)
    : [];
  const missing = (r: QueueItem) => (r.plan || []).some((s) => canChange(s) && !s.staff);
  const q = query.trim().toLowerCase();
  const shown = garments.filter(
    (r) =>
      (filter === "all" || (filter === "missing" ? missing(r) : r.overdue)) &&
      (!q ||
        (r.customer?.name || "").toLowerCase().includes(q) ||
        itemCode(r).toLowerCase().includes(q) ||
        q.startsWith(`${itemCode(r).toLowerCase()}-`) ||
        r.orderId.toLowerCase().includes(q))
  );

  async function change(row: QueueItem, stage: string, staffId: string) {
    setBusy(`${row.itemId}:${stage}`);
    try {
      const res = await apiJson<{ steps: PlanStep[] }>("/api/production/plan", {
        method: "POST",
        body: JSON.stringify({ itemId: row.itemId, stage, staffId })
      });
      setBoard((b) =>
        b ? { ...b, items: b.items.map((r) => (r.itemId === row.itemId ? { ...r, plan: res.steps } : r)) } : b
      );
      push(`${shortStage(stage)}: ${staff.find((s) => s._id === staffId)?.name || "worker"}`, "ok");
      setErr(null);
      setPicking(null);
    } catch (e) {
      setErr(describeApiError(e, "Could not change the worker"));
    } finally {
      setBusy(null);
    }
  }

  /** One person's order: name and due date, then one line per garment. */
  function OrderCard({ rows }: { rows: QueueItem[] }) {
    const lead = rows[0];
    const rush = lead.priority && lead.priority !== "NORMAL";
    return (
      <article className="rounded-lg border border-line bg-surface">
        <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
          <Link to={`/orders/${encodeURIComponent(lead.orderId)}`} className="min-w-0 hover:underline">
            <span className="font-semibold text-ink">{lead.customer?.name || "—"}</span>
            <span className="ml-2 text-xs text-ink-faint">{lead.orderId}</span>
            {rush && <span className="ml-2 text-[11px] font-semibold text-ink-muted">{lead.priority}</span>}
          </Link>
          <DuePill days={lead.daysRemaining} overdue={lead.overdue} text={daysLabel(lead.daysRemaining, lead.overdue)} />
        </header>
        <ul className="divide-y divide-line">
          {rows.map((row) => (
            <li key={row.itemId} className="px-4 py-3">
              <p className="mb-1.5 text-sm">
                <span className="font-medium text-ink">{typeName(row.clothingType)}</span>
                <span className="ml-2 font-mono text-[11px] text-ink-faint">{itemCode(row)}</span>
              </p>
              <StepDiagram steps={row.plan || []} onPick={(step) => setPicking({ row, step })} />
            </li>
          ))}
        </ul>
      </article>
    );
  }

  const counts = {
    all: garments.length,
    missing: garments.filter(missing).length,
    late: garments.filter((r) => r.overdue).length
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader
        title="Assign"
        hint="Workers are filled in automatically. Tap a name to change it — the scanner follows this."
      />

      {err && <ErrorState message={err} />}

      {!board ? (
        <Skeleton className="h-40" />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["all", "All"],
                ["missing", "Needs a worker"],
                ["late", "Late"]
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                className={clsx(
                  "min-h-9 rounded-control border px-3 text-xs font-medium",
                  filter === key
                    ? "border-ink bg-ink text-white"
                    : "border-line bg-surface text-ink-muted hover:text-ink"
                )}
              >
                {label} <span className="tabular">{counts[key]}</span>
              </button>
            ))}
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Name or code"
              className="ui-input mt-0 min-h-9 w-40 flex-1 text-sm sm:flex-none"
              aria-label="Find a garment"
            />
          </div>

          {shown.length === 0 ? (
            <EmptyState
              title={filter === "missing" ? "Every step has a worker" : "Nothing here"}
              body={filter === "missing" ? "The scanner will hand each garment to the planned worker." : "No garments in production match."}
            />
          ) : (
            <div className="space-y-5">
              {sections(shown).map((sec) =>
                sec.group ? (
                  <section key={sec.key} className="space-y-2">
                    <h2 className="flex flex-wrap items-baseline gap-x-2 px-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">Group</span>
                      <Link to={`/orders/groups/${sec.group._id}`} className="font-semibold text-ink hover:underline">
                        {sec.group.name}
                      </Link>
                      <span className="text-xs text-ink-muted">
                        {sec.orders.length} {sec.orders.length === 1 ? "person" : "people"}
                      </span>
                    </h2>
                    <div className="space-y-2 border-l border-line pl-3">
                      {sec.orders.map((o) => (
                        <OrderCard key={o.orderId} rows={o.rows} />
                      ))}
                    </div>
                  </section>
                ) : (
                  <OrderCard key={sec.key} rows={sec.orders[0].rows} />
                )
              )}
            </div>
          )}

          {picking && (
            <WorkerPicker
              title={`Who does ${shortStage(picking.step.stage).toLowerCase()}?`}
              subtitle={`${picking.row.customer?.name || "—"} · ${typeName(picking.row.clothingType)}`}
              step={picking.step}
              staff={staff}
              busy={Boolean(busy)}
              onChoose={(id) => void change(picking.row, picking.step.stage, id)}
              onClose={() => setPicking(null)}
            />
          )}

          {counts.missing > 0 && (
            <p className="max-sm:hidden text-xs text-ink-muted">
              A step stays empty when no one on duty has its skill.{" "}
              <Link to="/staff" className="font-semibold text-accent underline">
                Add skills under Staff
              </Link>
              .
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Late first, then RUSH/VIP, then the nearest due date. */
function urgent(a: QueueItem, b: QueueItem) {
  const rank = (r: QueueItem) => (r.overdue ? 0 : r.priority && r.priority !== "NORMAL" ? 1 : 2);
  return (
    rank(a) - rank(b) ||
    new Date(a.requiredCompletionDate || 0).getTime() - new Date(b.requiredCompletionDate || 0).getTime()
  );
}

type Section = {
  key: string;
  group: { _id: string; name: string } | null;
  orders: Array<{ orderId: string; rows: QueueItem[] }>;
};

/**
 * Group order → each person's order → their garments. Rows come sorted by
 * urgency, so each order and group sits where its most urgent garment is.
 */
function sections(rows: QueueItem[]): Section[] {
  const orders = new Map<string, QueueItem[]>();
  for (const r of rows) {
    if (!orders.has(r.orderId)) orders.set(r.orderId, []);
    orders.get(r.orderId)!.push(r);
  }
  const out: Section[] = [];
  const byGroup = new Map<string, Section>();
  for (const [orderId, list] of orders) {
    list.sort((a, b) => (a.itemIndex || 0) - (b.itemIndex || 0));
    const g = list[0].group;
    if (!g) {
      out.push({ key: orderId, group: null, orders: [{ orderId, rows: list }] });
      continue;
    }
    let sec = byGroup.get(g._id);
    if (!sec) {
      sec = { key: `group:${g._id}`, group: g, orders: [] };
      byGroup.set(g._id, sec);
      out.push(sec);
    }
    sec.orders.push({ orderId, rows: list });
  }
  return out;
}
