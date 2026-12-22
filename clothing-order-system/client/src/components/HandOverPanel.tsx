import { useState } from "react";
import { apiJson, ApiError } from "@/lib/api";
import type { Order } from "@/lib/types";
import { formatDate, formatMoney } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { typeName } from "@/lib/format";

/**
 * Part delivery: give the customer the finished garments now, the rest later.
 * Money owed is only a warning (close customers may take garments before paying).
 */
export function HandOverPanel({ order, onDone }: { order: Order; onDone: () => void }) {
  const garments = order.items.filter((it) => it.itemKind !== "part" && !it.parentItemId);
  const given = garments.filter((it) => it.handedOverAt);
  const ready = garments.filter((it): it is typeof it & { _id: string } => Boolean(it._id) && !it.handedOverAt && it.currentStage === "SHOWROOM");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const owed = Math.max(0, order.balanceRemaining || 0);
  const trusted = Boolean(order.customer?.trusted);

  if (order.productionStatus === "delivered" || (!ready.length && !given.length)) return null;

  async function handOver() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await apiJson<{ message: string }>(`/api/payments/order/${encodeURIComponent(order.orderId)}/hand-over`, {
        method: "POST",
        body: JSON.stringify({ itemIds: picked })
      });
      setMsg(r.message);
      setPicked([]);
      onDone();
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : "Could not hand over");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold text-ink">Give to the customer now</h2>
        <p className="text-xs text-ink-muted">
          {given.length} of {garments.length} handed over
        </p>
      </div>
      <div className="space-y-3 rounded-2xl border border-line bg-surface p-4">
        {given.length > 0 && (
          <p className="text-xs text-ink-muted">
            Already given: {given.map((g) => `${typeName(g.clothingType)} (${formatDate(g.handedOverAt || "")})`).join(" · ")}
          </p>
        )}
        {ready.length === 0 ? (
          <p className="text-sm text-ink-muted">Nothing else is finished yet.</p>
        ) : (
          <>
            <ul className="space-y-1">
              {ready.map((it) => (
                <li key={it._id}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink">
                    <input
                      type="checkbox"
                      className="h-5 w-5"
                      checked={picked.includes(it._id)}
                      onChange={(e) => setPicked((p) => (e.target.checked ? [...p, it._id] : p.filter((x) => x !== it._id)))}
                    />
                    {typeName(it.clothingType)}
                    <span className="text-xs text-ink-muted">· finished</span>
                  </label>
                </li>
              ))}
            </ul>
            {owed > 0 && picked.length > 0 && (
              <p className={trusted ? "text-xs text-ink-muted" : "bg-amber-50 px-3 py-2 text-sm text-amber-900"}>
                {formatMoney(owed)} still to pay on this order.{trusted ? " Trusted customer." : " You can still hand it over."}
              </p>
            )}
            <Button type="button" size="sm" disabled={busy || !picked.length} onClick={() => void handOver()}>
              {busy ? "Saving…" : picked.length ? `Hand over ${picked.length}` : "Choose what to give"}
            </Button>
          </>
        )}
        {msg && <p className="text-sm text-ink">{msg}</p>}
      </div>
    </section>
  );
}
