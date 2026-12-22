import { GarmentTile } from "@/components/GarmentIcon";
import { useChanged } from "@/hooks/useChanged";
import { partName } from "@/lib/labels";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { apiJson, ApiError } from "@/lib/api";
import type { ClothingTypeConfig, Order } from "@/lib/types";
import { SpecSheet } from "@/components/SpecSheet";
import { daysLabel, formatDate, formatMoney, labelBarcode, productionStatusLabel, shortOrderId, stageLabel, boardStatusLabel } from "@/lib/format";
import { effectiveScanSequence, stageSequenceFor } from "@/lib/stages";
import { PageHeader, ErrorState, Skeleton, Badge } from "@/components/ui/PageHeader";
import { StageStrip } from "@/components/StageStrip";
import { SmartImage } from "@/components/SmartImage";
import clsx from "clsx";
import { useAuth } from "@/context/AuthContext";
import { canWriteOrders, canSee, canDeleteOrders, canSeeMoney } from "@/lib/roles";
import { RowActions } from "@/components/RowActions";
import { CancelOrder } from "@/components/CancelOrder";
import { PaymentsPanel } from "@/components/PaymentsPanel";
import { HandOverPanel } from "@/components/HandOverPanel";
import { typeName } from "@/lib/format";

export function OrderDetailPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [order, setOrder] = useState<Order | null>(null);
  const [types, setTypes] = useState<ClothingTypeConfig[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    apiJson<ClothingTypeConfig[]>("/api/clothing-types")
      .then(setTypes)
      .catch(() => setTypes([]));
  }, []);

  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey((k) => k + 1);
  useChanged(reload);

  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await apiJson<Order>(`/api/orders/${encodeURIComponent(orderId)}`);
        if (!cancelled) setOrder(data);
      } catch (e) {
        if (!cancelled) setErr(e instanceof ApiError ? e.message : "Could not load this order from the API");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [orderId, reloadKey]);

  if (err && !order) {
    return <ErrorState title="Order API failed" message={err} />;
  }
  if (!order) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-40" />
        <Skeleton className="h-32" />
      </div>
    );
  }

  const due = new Date(order.requiredCompletionDate);
  const overdue = due.getTime() < Date.now() && !["completed", "ready_to_pack", "ready_for_pickup", "delivered"].includes(order.productionStatus);
  const days = (due.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
  const canEdit = canWriteOrders(user?.role);
  const canLabels = canSee(user?.role, "labels");
  const canDelete = canDeleteOrders(user?.role);
  // A ready-made order has no customer to pay: its sale prices are on the labels.
  const money = canSeeMoney(user?.role) && !order?.forStock;
  const customerId = order.customerId || order.customer?._id;
  const paid = (order.balanceRemaining || 0) <= 0;
  const isDelivered = order.productionStatus === "delivered";

  return (
    <div className="space-y-8">
      <PageHeader
        title={shortOrderId(order.orderId)}
        description={`${order.customerName || order.customer?.name || "Customer"} · ${formatDate(order.createdAt)}`}
        actions={
          <RowActions
            actions={[
              {
                label: "Print labels",
                hidden: !canLabels,
                to: `/orders/${encodeURIComponent(order.orderId)}/print-labels`
              },
              {
                label: "Edit order",
                hidden: !canEdit,
                to: `/orders/${encodeURIComponent(order.orderId)}/edit`
              },
              {
                label: "View customer",
                hidden: !customerId,
                to: customerId ? `/customers/${customerId}` : undefined
              },
              {
                label: "Delete order",
                hidden: !canDelete,
                danger: true,
                confirm:
                  "This permanently deletes the order and all garments, assignments, and production history. This cannot be undone.",
                onClick: () => {
                  void (async () => {
                    try {
                      await apiJson(`/api/orders/${encodeURIComponent(order.orderId)}`, { method: "DELETE" });
                      navigate("/orders");
                    } catch (e) {
                      setErr(e instanceof ApiError ? e.message : "Could not delete order");
                    }
                  })();
                }
              }
            ]}
          />
        }
      />

      <section className={clsx("grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line", money ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
        <Fact
          label={order.forStock ? "For" : "Customer"}
          value={
            customerId ? (
              <Link to={`/customers/${customerId}`} className="hover:text-accent">
                {order.customerName || order.customer?.name || "—"}
              </Link>
            ) : (
              order.customerName || "—"
            )
          }
          hint={order.forStock ? "No customer — made for the shop" : order.customerPhone || order.customer?.phone}
        />
        {order.group && (
          <Fact
            label="Group"
            value={
              <Link to={`/orders/groups/${order.group._id}`} className="hover:text-accent">
                {order.group.name}
              </Link>
            }
            hint={order.group.responsibleName}
          />
        )}
        <Fact
          label="Due"
          value={isDelivered ? "Delivered" : daysLabel(days, overdue)}
          hint={isDelivered ? `Was due ${formatDate(order.requiredCompletionDate)}` : formatDate(order.requiredCompletionDate)}
          warn={overdue}
        />
        <Fact
          label="Priority / status"
          value={order.priority && order.priority !== "NORMAL" ? order.priority : "Normal"}
          hint={
            order.productionStatus === "pending" &&
            order.items.some((it) => it.handedOverAt || it.doneBy?.length || it.boardStatus === "in_progress" || it.boardStatus === "off_site")
              ? "In production"
              : productionStatusLabel(order.productionStatus)
          }
        />
        {money && (
          <Fact
            label="Balance"
            value={paid ? "Paid in full" : `${formatMoney(order.balanceRemaining)} due`}
            hint={`Paid ${formatMoney(order.depositPaid)} of ${formatMoney(order.totalAgreedPrice)}`}
            warn={!paid && order.productionStatus === "delivered"}
          />
        )}
      </section>

      {(canDelete || order.cancelledAt) && !order.forStock && <CancelOrder order={order} onDone={reload} />}

      {order.fittingDate && !order.cancelledAt && <p className="text-sm text-ink">Fitting on {formatDate(order.fittingDate)}</p>}

      {money && Boolean(order.priceChanges?.length) && (
        <ul className="space-y-1 text-sm text-ink-muted">
          {order.priceChanges!.map((c) => (
            <li key={c.at}>
              Price {formatMoney(c.from)} to {formatMoney(c.to)} on {formatDate(c.at)}
              {c.reason ? `: ${c.reason}` : ""}
              {c.by ? ` (${c.by})` : ""}
            </li>
          ))}
        </ul>
      )}

      {money && Boolean(order.discountAmount) && (
        <p className="text-sm text-ink-muted">
          Discount given: {formatMoney(order.discountAmount)} ({(order.discountReasons || []).join(", ")})
        </p>
      )}

      {money && (
        <PaymentsPanel
          orderId={order.orderId}
          canWrite={canEdit}
          canDelete={canDelete}
          onChange={(m) => setOrder((o) => (o ? { ...o, depositPaid: m.paid, balanceRemaining: m.balance } : o))}
        />
      )}

      {/* Ready-made pieces leave production from the Scanner (order label → Send to the shop). */}
      {!order.forStock && <HandOverPanel order={order} onDone={reload} />}

      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-semibold text-ink">Garments</h2>
          <p className="text-xs text-ink-muted">
            {order.completion
              ? `${order.completion.completed}/${order.completion.total} complete`
              : `${order.items.filter((it) => it.itemKind !== "part").length} items`}
            {isDelivered
              ? " · Delivered"
              : order.completion?.readyToPack ||
            order.productionStatus === "ready_to_pack" ||
            order.productionStatus === "ready_for_pickup"
              ? order.productionStatus === "ready_for_pickup" || order.packedAt
                ? " · Ready for pickup"
                : " · Ready to pack"
              : ""}
          </p>
        </div>
        <ul className="space-y-3">
          {order.items.filter((it) => it.itemKind !== "part").map((it) => {
            const stages = effectiveScanSequence(
              stageSequenceFor(it.clothingType, types),
              it.offSiteStages || []
            );
            const away = it.boardStatus === "off_site";
            const current = away ? "OFF_SITE" : it.currentStage || it.nextStage || stages[0];
            const locationLabel = isDelivered || it.handedOverAt
              ? "With the customer"
              : away
              ? "Off-site"
              : it.nextStage === "OFF_SITE"
                ? "In shop — send off-site"
                : stageLabel(current);
            const thumb = it.images?.[0]?.imageUrl || it.imagePath;
            return (
              <li key={it._id || it.barcodeValue} className="rounded-2xl border border-line bg-surface p-4">
                <div className="flex flex-wrap items-start gap-4">
                  {thumb ? (
                    <SmartImage src={thumb} alt="" className="h-16 w-16 rounded-control object-cover" />
                  ) : (
                    <GarmentTile type={it.clothingType} className="h-14 w-14 sm:h-16 sm:w-16" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-ink">{typeName(it.clothingType)}</p>
                        <p className="font-mono text-[11px] text-ink-muted">
                          {it.labelBarcode || labelBarcode(order.orderId, order.items.indexOf(it) + 1, it.barcodeValue)}
                        </p>
                        <p className="mt-1 text-xs capitalize text-ink-muted">
                          {it.size}
                          {it.fabricType && it.fabricType !== "unspecified" ? ` · ${it.fabricType}` : ""}
                          {it.color && it.color !== "unspecified" ? ` · ${it.color}` : ""}
                        </p>
                        {it.offSiteTrip ? (
                          <p className="mt-1 text-xs font-medium text-amber-800">
                            With {it.offSiteTrip.handlerName || "an outside maker"}
                            {it.offSiteTrip.expectedReturnAt
                              ? ` · due back ${formatDate(it.offSiteTrip.expectedReturnAt)}`
                              : ""}
                            {it.offSiteTrip.overdue ? " · late" : ""}
                          </p>
                        ) : it.awaitingMaker ? (
                          <p className="mt-1 text-xs font-medium text-amber-800">
                            Made by an outside maker · not sent yet ·{" "}
                            <Link to="/off-site" className="underline">
                              Send
                            </Link>
                          </p>
                        ) : null}
                      </div>
                      <div className="sm:text-right">
                        {isDelivered || it.handedOverAt ? (
                          <Badge tone="ok">{isDelivered ? "Delivered" : "Handed over"}</Badge>
                        ) : it.boardStatus && (
                          <Badge tone={it.boardStatus === "waiting" ? "warn" : it.boardStatus === "in_progress" || it.boardStatus === "off_site" ? "progress" : "ok"}>
                            {boardStatusLabel(it.boardStatus)}
                          </Badge>
                        )}
                        {!isDelivered && !it.handedOverAt && (it.workerName || !it.doneBy?.length) && (
                          <p className="mt-1 text-xs text-ink-muted">{it.workerName || "No worker yet"}</p>
                        )}
                        <p className="text-xs capitalize text-ink-muted">{locationLabel}</p>
                      </div>
                    </div>
                    <div className="mt-3">
                      <StageStrip stages={stages} current={current} compact />
                    </div>
                    {it.doneBy && it.doneBy.length > 0 && (
                      <p className="mt-2 text-xs text-ink-muted">
                        <span className="font-semibold text-ink">Done by: </span>
                        {it.doneBy.map((d) => `${stageLabel(d.stage)} — ${d.name}`).join(" · ")}
                      </p>
                    )}
                    <details className="group mt-3 rounded-xl bg-canvas px-3" open={window.innerWidth >= 1024}>
                      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-semibold text-accent">
                        Specifications
                        <span aria-hidden className="transition-transform group-open:rotate-90">›</span>
                      </summary>
                      <div className="pb-3">
                        <SpecSheet item={it} />
                      </div>
                    </details>
                    {it.offSiteStages?.length ? (
                      <p className="mt-2 text-xs text-ink-muted">
                        Off-site stages: {it.offSiteStages.map((s) => stageLabel(s)).join(" · ")}
                      </p>
                    ) : null}
                    {it.readyForAssembly ? (
                      <p className="mt-2 text-xs font-semibold text-accent">Ready for assembly</p>
                    ) : null}
                    {(it.parts || order.items.filter((p) => p.parentItemId === it._id)).length > 0 && (
                      <ul className="mt-3 space-y-1 text-xs text-ink-muted">
                        {(it.parts || order.items.filter((p) => p.parentItemId === it._id)).map((p) => (
                          <li key={p._id} className="flex justify-between gap-2 font-mono">
                            <span>
                              {p.labelBarcode || p.barcodeValue} · {partName(p.partCode)}
                            </span>
                            <span className="font-sans capitalize">{stageLabel(p.currentStage || p.nextStage || "")}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {it._id && (
                      <div className="mt-3">
                        <RowActions
                          align="left"
                          actions={[
                            { label: "View garment", to: `/garments/${encodeURIComponent(it._id)}` },
                            {
                              label: "Take to scanner",
                              to: `/scan?barcode=${encodeURIComponent(it.labelBarcode || it.barcodeValue || "")}`
                            }
                          ]}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function Fact({
  label,
  value,
  hint,
  warn
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  warn?: boolean;
}) {
  return (
    <div className="bg-surface px-4 py-3">
      <p className="ui-label">{label}</p>
      <p className={`mt-1 font-semibold ${warn ? "text-red-700" : "text-ink"}`}>{value}</p>
      {hint ? <p className="text-xs text-ink-muted">{hint}</p> : null}
    </div>
  );
}
