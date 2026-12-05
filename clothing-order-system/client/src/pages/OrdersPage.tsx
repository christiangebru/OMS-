import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiJson, describeApiError } from "@/lib/api";
import type { Order, OrderGroup } from "@/lib/types";
import { daysLabel, formatDate, formatMoney, productionStatusLabel, shortOrderId, stageLabel } from "@/lib/format";
import { PageHeader, EmptyState, ErrorState } from "@/components/ui/PageHeader";
import { DuePill, StageChip } from "@/components/StageChip";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/context/AuthContext";
import { canWriteOrders, canDeleteOrders, canSee, canSeeMoney } from "@/lib/roles";
import { FilterChips } from "@/components/ui/FilterChips";
import { RowActions } from "@/components/RowActions";
import clsx from "clsx";

const LANES = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "waiting", label: "Waiting" },
  { id: "in_production", label: "In production" },
  { id: "ready", label: "Ready" },
  { id: "delivered", label: "Delivered" },
  { id: "overdue", label: "Overdue" },
  { id: "priority", label: "Priority" }
] as const;
type Lane = (typeof LANES)[number]["id"];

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
  const [lane, setLane] = useState<Lane>("active");
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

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
  }, [q]);

  async function deleteOrder(orderId: string) {
    try {
      await apiJson(`/api/orders/${encodeURIComponent(orderId)}`, { method: "DELETE" });
      setOrders((list) => list.filter((o) => o.orderId !== orderId));
    } catch (e) {
      setErr(describeApiError(e, "Could not delete order"));
    }
  }

  const visibleOrders = useMemo(() => {
    return orders.filter((o) => {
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
      if (lane === "priority") return o.priority === "RUSH" || o.priority === "VIP";
      return true;
    });
  }, [orders, lane]);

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
        description="Individual orders and event groups in one list."
        actions={
          canCreate ? (
            <Link to="/orders/new">
              <Button>New order</Button>
            </Link>
          ) : undefined
        }
      />

      <input
        id="search-q"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Customer, batch, ORD-1042, RMD-1043, group…"
        className="ui-input max-w-md"
        aria-label="Search orders"
      />
      <FilterChips options={[...LANES]} value={lane} onChange={setLane} ariaLabel="Order filters" />

      {err && <ErrorState title="Could not load orders" message={err} />}

      {!loading && !ungrouped.length && !groupsOnPage.length && (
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
                            <span className="ml-2 text-ink-muted">{o.items.filter((it) => it.itemKind !== "part").map((it) => it.clothingType).join(" · ")}</span>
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
                    {rush && <span className="ml-2 text-[11px] font-bold text-amber-800">{o.priority}</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    <span className="font-mono">{shortOrderId(o.orderId)}</span> · ordered {formatDate(o.createdAt)}
                  </p>
                </div>
                <ul className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
                  {garments.map((it) => (
                    <li key={it._id} className="flex min-w-0 items-center gap-1.5 text-sm text-ink">
                      <span className="truncate">{it.clothingType}</span>
                      <StageChip
                        stage={o.productionStatus === "delivered" ? "DELIVERED" : it.currentStage}
                        label={
                          o.productionStatus === "delivered"
                            ? "Delivered"
                            : it.stageDone && it.currentStage
                              ? `${stageLabel(it.currentStage)} ✓`
                              : undefined
                        }
                      />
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
