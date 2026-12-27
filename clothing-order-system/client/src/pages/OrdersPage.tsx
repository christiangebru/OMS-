import { Select } from "@/components/ui/Select";
import { useEffect, useMemo, useState } from "react";
import { useChangedCount } from "@/hooks/useChanged";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { apiJson, describeApiError } from "@/lib/api";
import type { Order, OrderGroup } from "@/lib/types";
import { daysLabel, formatDate, formatMoney, productionStatusLabel, shortOrderId, stageLabel } from "@/lib/format";
import { PageHeader, EmptyState, ErrorState } from "@/components/ui/PageHeader";
import { DuePill, StageChip } from "@/components/StageChip";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/context/AuthContext";
import { canWriteOrders, canDeleteOrders, canSee, canSeeMoney } from "@/lib/roles";
import { FilterChips } from "@/components/ui/FilterChips";
import { FilterPanel } from "@/components/FilterPanel";
import { RowActions } from "@/components/RowActions";
import clsx from "clsx";
import { typeName } from "@/lib/format";

/** Where an order stands, and what needs attention: two separate questions. */
const STATUS_LANES = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "waiting", label: "Waiting" },
  { id: "in_production", label: "In production" },
  { id: "ready", label: "Ready" },
  { id: "delivered", label: "Delivered" }
] as const;
const ATTENTION_LANES = [
  { id: "overdue", label: "Late" },
  { id: "week", label: "Due this week" },
  { id: "priority", label: "Priority" }
] as const;
const LANES = [...STATUS_LANES, ...ATTENTION_LANES];
type Lane = (typeof LANES)[number]["id"];

const SORTS = [
  { id: "due", label: "Due date, soonest first" },
  { id: "new", label: "Newest first" },
  { id: "name", label: "Customer name" },
  { id: "owed", label: "Most owed first" }
] as const;
type Sort = (typeof SORTS)[number]["id"];

const orderNumber = (o: Order) => Number(o.orderId.replace(/\D/g, "")) || 0;
const owed = (o: Order) => Math.max(0, (o.totalAgreedPrice || 0) - (o.depositPaid || 0));
const SORTERS: Record<Sort, (a: Order, b: Order) => number> = {
  due: (a, b) => new Date(a.requiredCompletionDate).getTime() - new Date(b.requiredCompletionDate).getTime(),
  new: (a, b) => orderNumber(b) - orderNumber(a),
  name: (a, b) => (a.customerName || a.customer?.name || "").localeCompare(b.customerName || b.customer?.name || ""),
  owed: (a, b) => owed(b) - owed(a)
};

type OrderGarment = Order["items"][number];

/** Identical pieces at the same step show once ("10 × Shirt · Not started"). */
function groupGarments(garments: OrderGarment[], delivered: boolean) {
  const groups: { key: string; count: number; item: OrderGarment; stage?: string; label?: string }[] = [];
  for (const it of garments) {
    const stage = delivered ? "DELIVERED" : (it.currentStage ?? undefined);
    const label = delivered ? "Delivered" : it.stageDone && it.currentStage ? `${stageLabel(it.currentStage)} ✓` : undefined;
    const key = [it.clothingType, stage, label].join("|");
    const hit = groups.find((g) => g.key === key);
    if (hit) hit.count += 1;
    else groups.push({ key, count: 1, item: it, stage, label });
  }
  return groups;
}

function inLane(o: Order, lane: Lane) {
  if (lane === "active") return o.productionStatus !== "delivered";
  if (lane === "waiting") return o.productionStatus === "pending";
  if (lane === "in_production") return ["cutting", "stitching", "finishing"].includes(o.productionStatus);
  if (lane === "ready")
    return (
      o.productionStatus === "completed" ||
      o.productionStatus === "ready_to_pack" ||
      o.productionStatus === "ready_for_pickup"
    );
  if (lane === "delivered") return o.productionStatus === "delivered";
  if (lane === "overdue") {
    return (
      new Date(o.requiredCompletionDate).getTime() < Date.now() &&
      !["completed", "delivered"].includes(o.productionStatus)
    );
  }
  if (lane === "week") {
    if (["completed", "ready_to_pack", "ready_for_pickup", "delivered"].includes(o.productionStatus)) return false;
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const days = (new Date(o.requiredCompletionDate).getTime() - startOfToday.getTime()) / 86400000;
    return days >= 0 && days < 7;
  }
  if (lane === "priority") return o.priority === "RUSH" || o.priority === "VIP";
  return true;
}

export function OrdersPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const canCreate = canWriteOrders(user?.role);
  const canDelete = canDeleteOrders(user?.role);
  const canLabels = canSee(user?.role, "labels");
  const money = canSeeMoney(user?.role);
  const [orders, setOrders] = useState<Order[]>([]);
  const [groups, setGroups] = useState<OrderGroup[]>([]);
  const [q, setQ] = useState("");
  const [params] = useSearchParams();
  const fromLink = LANES.find((l) => l.id === params.get("lane"))?.id;
  const [lane, setLane] = useState<Lane>(fromLink ?? "active");
  const [sort, setSort] = useState<Sort>("due");
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const changed = useChangedCount();
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
      try {
        const data = await apiJson<Order[]>(`/api/orders${qs}`);
        if (!cancelled) {
          setOrders(data);
          setErr(null);
        }
      } catch (e) {
        if (!cancelled) setErr(describeApiError(e, "Failed to load orders"));
      }
      try {
        const groupData = await apiJson<OrderGroup[]>(`/api/order-groups${qs}`);
        if (!cancelled) setGroups(groupData);
      } catch {
        if (!cancelled) setGroups([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [q, changed]);

  async function deleteOrder(orderId: string) {
    try {
      await apiJson(`/api/orders/${encodeURIComponent(orderId)}`, { method: "DELETE" });
      setOrders((list) => list.filter((o) => o.orderId !== orderId));
    } catch (e) {
      setErr(describeApiError(e, "Could not delete order"));
    }
  }

  const visibleOrders = useMemo(
    () => orders.filter((o) => inLane(o, lane)).sort(SORTERS[sort]),
    [orders, lane, sort]
  );

  const groupedIds = useMemo(
    () => new Set(orders.filter((o) => o.groupId).map((o) => o.groupId as string)),
    [orders]
  );
  const ungrouped = visibleOrders.filter((o) => !o.groupId);
  const groupsOnPage = groups.filter((g) => groupedIds.has(g._id) || visibleOrders.some((o) => o.groupId === g._id));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Orders"
        hint="Individual orders and event groups in one list."
        actions={
          canCreate ? (
            <Link to="/orders/new">
              <Button>New order</Button>
            </Link>
          ) : undefined
        }
      />

      <div className="flex gap-2">
        <input
          id="search-q"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Customer, batch, ORD-1042, RMD-1043, group…"
          className="ui-input mt-0 min-w-0 max-w-md flex-1"
          aria-label="Search orders"
        />
        <FilterPanel
          active={(lane !== "active" ? 1 : 0) + (sort !== "due" ? 1 : 0)}
          onReset={() => {
            setLane("active");
            setSort("due");
          }}
        >
          <label className="block">
            <span className="ui-label">Sort by</span>
            <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="ui-input">
              {SORTS.filter((s) => money || s.id !== "owed").map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </label>
          {[
            { title: "Status", lanes: STATUS_LANES },
            { title: "Needs attention", lanes: ATTENTION_LANES }
          ].map((row) => (
            <div key={row.title}>
              <p className="ui-label mb-1">{row.title}</p>
              <FilterChips
                options={row.lanes.map((l) => ({ id: l.id as Lane, label: l.label, count: orders.filter((o) => inLane(o, l.id)).length }))}
                value={lane}
                onChange={setLane}
                ariaLabel={row.title}
              />
            </div>
          ))}
        </FilterPanel>
      </div>
      <p className="text-sm text-ink-muted">
        {LANES.find((l) => l.id === lane)?.label} · {SORTS.find((s) => s.id === sort)?.label}
      </p>

      {err && <ErrorState title="Could not load orders" message={err} />}

      {!loading && !err && !ungrouped.length && !groupsOnPage.length && (
        <EmptyState
          title="No orders match"
          body="Try clearing filters, or create a new order."
          action={
            canCreate ? (
              <Link to="/orders/new">
                <Button>New order</Button>
              </Link>
            ) : undefined
          }
        />
      )}

      <ul className="space-y-3">
        {groupsOnPage.map((g) => {
          const members = visibleOrders.filter((o) => o.groupId === g._id);
          const open = expanded[g._id];
          return (
            <li key={g._id} className="rounded-control border border-l-4 border-line border-l-slate-400 bg-surface shadow-card">
              <button
                type="button"
                className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-4 text-left"
                onClick={() => setExpanded((p) => ({ ...p, [g._id]: !p[g._id] }))}
              >
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">Group</p>
                  <p className="mt-0.5 text-base font-semibold text-ink">{g.name}</p>
                  <p className="mt-1 text-xs text-ink-muted">
                    {g.orderCount ?? members.length} orders
                    {g.responsibleName ? ` · ${g.responsibleName}` : ""}
                    {g.responsiblePhone ? ` · ${g.responsiblePhone}` : ""}
                    {g.earliestDue ? ` · Due ${formatDate(g.earliestDue)}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-medium text-ink">
                    {g.readyCount || 0} / {g.orderCount || members.length} ready
                  </p>
                  <p className="text-xs text-ink-muted">
                    {g.status || "In Production"}
                    {(g.outstanding || 0) > 0 ? ` · ${formatMoney(g.outstanding)} outstanding` : ""}
                  </p>
                </div>
              </button>
              {open && (
                <div className="border-t border-line px-4 py-3">
                  <div className="mb-2 flex justify-end gap-2">
                    <Button type="button" size="sm" variant="secondary" onClick={() => navigate(`/orders/groups/${g._id}`)}>
                      Group details
                    </Button>
                    {canCreate && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => navigate(`/orders/groups/${g._id}`)}
                      >
                        Edit group
                      </Button>
                    )}
                  </div>
                  <ul className="divide-y divide-line">
                    {members.map((o) => (
                      <li key={o.orderId}>
                        <Link
                          to={`/orders/${encodeURIComponent(o.orderId)}`}
                          className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-accent"
                        >
                          <span>
                            <span className="font-mono text-xs font-semibold">{shortOrderId(o.orderId)}</span>
                            <span className="ml-2">{o.customerName || o.customer?.name}</span>
                            {o.cancelledAt && <span className="ml-2 text-xs font-semibold text-red-700">Cancelled</span>}
                            <span className="ml-2 text-ink-muted">{o.items.filter((it) => it.itemKind !== "part").map((it) => typeName(it.clothingType)).join(" · ")}</span>
                          </span>
                          <span className="flex items-center gap-2 text-xs text-ink-muted">
                            <StageChip
                              stage={o.productionStatus === "delivered" ? "DELIVERED" : o.items[0]?.currentStage}
                              label={o.productionStatus === "delivered" ? "Delivered" : undefined}
                            />
                            {formatDate(o.requiredCompletionDate)}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
        {ungrouped.map((o) => {
          const done = ["completed", "ready_to_pack", "ready_for_pickup", "delivered"].includes(o.productionStatus);
          const days = (new Date(o.requiredCompletionDate).getTime() - Date.now()) / 86400000;
          const overdue = days < 0 && !done;
          const rush = o.priority && o.priority !== "NORMAL";
          const balance = Math.max(0, (o.totalAgreedPrice || 0) - (o.depositPaid || 0));
          const garments = (o.items || []).filter((it) => it.itemKind !== "part");
          return (
            <li
              key={o.orderId}
              className={clsx(
                "flex items-stretch gap-2 rounded-control border border-l-4 bg-surface shadow-card transition hover:shadow-lift",
                o.productionStatus === "delivered"
                  ? "border-line border-l-emerald-500"
                  : overdue
                    ? "border-red-200 border-l-red-500"
                    : rush
                      ? "border-line border-l-amber-500"
                      : "border-line border-l-line-strong"
              )}
            >
              <Link
                to={`/orders/${encodeURIComponent(o.orderId)}`}
                className="grid min-w-0 flex-1 gap-x-4 gap-y-2 px-4 py-3 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1.6fr)_auto] sm:items-center"
              >
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold text-ink">
                    {o.customerName || o.customer?.name || "—"}
                    {o.cancelledAt && <span className="ml-2 text-xs font-semibold text-red-700">Cancelled</span>}
                    {rush && <span className="ml-2 text-[11px] font-bold text-amber-800">{o.priority}</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    <span className="font-mono">{shortOrderId(o.orderId)}</span> · ordered {formatDate(o.createdAt)}
                  </p>
                </div>
                <ul className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
                  {groupGarments(garments, o.productionStatus === "delivered").map((g) => (
                    <li key={g.key} className="flex min-w-0 items-center gap-1.5 text-sm text-ink">
                      <span className="truncate">
                        {g.count > 1 ? `${g.count} × ` : ""}
                        {typeName(g.item.clothingType)}
                      </span>
                      <StageChip stage={g.stage} label={g.label} />
                    </li>
                  ))}
                </ul>
                <div className="flex items-center gap-3 sm:flex-col sm:items-end sm:gap-1">
                  {done ? (
                    <span
                      className={clsx(
                        "whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold",
                        o.productionStatus === "delivered" ? "bg-emerald-50 text-emerald-800" : "bg-accent-soft text-accent"
                      )}
                    >
                      {productionStatusLabel(o.productionStatus)}
                    </span>
                  ) : (
                    <DuePill days={days} overdue={overdue} text={daysLabel(days, overdue)} />
                  )}
                  {o.forStock ? (
                    <span className="whitespace-nowrap text-xs font-semibold text-accent">Ready-made</span>
                  ) : money && (
                    <span className={clsx("whitespace-nowrap text-xs", balance > 0 ? "text-ink" : "text-emerald-700")}>
                      {balance > 0 ? `${formatMoney(balance)} due` : "Paid"}
                    </span>
                  )}
                </div>
              </Link>
              <div className="flex items-center pr-2">
              <RowActions
                actions={[
                  { label: "View", to: `/orders/${encodeURIComponent(o.orderId)}` },
                  {
                    label: "Edit",
                    hidden: !canCreate,
                    to: `/orders/${encodeURIComponent(o.orderId)}/edit`
                  },
                  {
                    label: "Print labels",
                    hidden: !canLabels,
                    to: `/orders/${encodeURIComponent(o.orderId)}/print-labels`
                  },
                  {
                    label: "Delete order",
                    hidden: !canDelete,
                    danger: true,
                    confirm:
                      "This permanently deletes the order and all garments, assignments, and production history. This cannot be undone.",
                    onClick: () => void deleteOrder(o.orderId)
                  }
                ]}
              />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
