import { useState } from "react";
import { apiJson, ApiError } from "@/lib/api";
import type { Order } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { formatDate, formatMoney } from "@/lib/format";

/** Calling an order off (or putting it back). Nothing is deleted. */
export function CancelOrder({ order, onDone }: { order: Order; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [refund, setRefund] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const paid = order.depositPaid || 0;

  async function post(path: "cancel" | "restore", body: object) {
    setBusy(true);
    setErr("");
    try {
      await apiJson(`/api/orders/${encodeURIComponent(order.orderId)}/${path}`, { method: "POST", body: JSON.stringify(body) });
      setOpen(false);
      onDone();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  if (order.cancelledAt) {
    return (
      <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
        <p className="text-sm text-red-900">
          Cancelled {formatDate(order.cancelledAt)}: {order.cancelReason}
        </p>
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void post("restore", {})}>
          Put it back
        </Button>
        {err && <p className="w-full text-sm text-red-700">{err}</p>}
      </div>
    );
  }
  if (order.productionStatus === "delivered") return null;
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="min-h-11 text-sm font-semibold text-red-700 hover:underline">
        Cancel order
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border border-line bg-surface p-3">
      <label className="block">
        <span className="ui-label">Why is it cancelled?</span>
        <input className="ui-input" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {paid > 0 && (
        <label className="block">
          <span className="ui-label">Money given back (paid {formatMoney(paid)})</span>
          <input className="ui-input tabular" type="number" min={0} max={paid} inputMode="numeric" value={refund} onChange={(e) => setRefund(e.target.value)} />
        </label>
      )}
      <div className="flex gap-2">
        <Button type="button" disabled={busy || !reason.trim()} onClick={() => void post("cancel", { reason, refund: Number(refund) || 0 })}>
          Cancel this order
        </Button>
        <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
          Keep it
        </Button>
      </div>
      {err && <p className="text-sm text-red-700">{err}</p>}
    </div>
  );
}
