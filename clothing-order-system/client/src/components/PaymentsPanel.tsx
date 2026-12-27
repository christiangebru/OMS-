import { dayOf, today } from "@/lib/day";
import { Select } from "@/components/ui/Select";
import { DateField } from "@/components/ui/DateField";
import { askConfirm } from "@/components/ui/Confirm";
import { newRequestId } from "@/lib/requestId";
import { useEffect, useState } from "react";
import { apiJson, ApiError } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import { PAYMENT_METHODS, methodLabel, type MoneyState, type PaymentMethod } from "@/lib/payments";
import { Button } from "@/components/ui/Button";

/** Money for one order: what was paid, how, by whom — and a quick form to add a payment. */
export function PaymentsPanel({
  orderId,
  canWrite,
  canDelete,
  onChange
}: {
  orderId: string;
  canWrite: boolean;
  canDelete: boolean;
  onChange?: (m: MoneyState) => void;
}) {
  const [money, setMoney] = useState<MoneyState | null>(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    apiJson<MoneyState>(`/api/payments/order/${encodeURIComponent(orderId)}`)
      .then(setMoney)
      .catch((e) => setErr(e instanceof ApiError ? e.message : "Could not load payments"));
  }, [orderId]);

  function update(m: MoneyState) {
    setMoney(m);
    onChange?.(m);
  }

  async function remove(id: string) {
    if (!(await askConfirm({ title: "Remove this payment?", body: "Use it only for a payment entered by mistake.", action: "Remove", danger: true }))) return;
    try {
      update(await apiJson<MoneyState>(`/api/payments/${id}`, { method: "DELETE" }));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not remove the payment");
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold text-ink">Payments</h2>
        {money && (
          <p className="text-xs text-ink-muted">
            Paid {formatMoney(money.paid)} of {formatMoney(money.totalAgreedPrice)}
            {money.balance > 0 ? (
              <span className="font-semibold text-red-700"> · {formatMoney(money.balance)} due</span>
            ) : (
              <span className="font-semibold text-emerald-700"> · paid in full</span>
            )}
          </p>
        )}
      </div>
      {err && <p className="text-sm text-red-700">{err}</p>}
      <div className="rounded-2xl border border-line bg-surface">
        {money && money.payments.length === 0 && <p className="px-4 py-3 text-sm text-ink-muted">No payments yet.</p>}
        {money && money.payments.length > 0 && (
          <ul className="divide-y divide-line text-sm">
            {money.payments.map((p) => (
              <li key={p._id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="font-medium text-ink">
                    <span className="tabular">{formatMoney(p.amount)}</span>
                    <span className="font-normal text-ink-muted"> · {methodLabel(p.method)}</span>
                  </p>
                  <p className="text-xs text-ink-muted">
                    {formatDate(p.paidAt)}
                    {p.recordedBy ? ` · ${p.recordedBy}` : ""}
                    {p.note ? ` · ${p.note}` : ""}
                  </p>
                </div>
                {canDelete && (
                  <button type="button" onClick={() => void remove(p._id)} className="min-h-9 px-2 text-xs text-ink-muted hover:text-red-700">
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canWrite && money && (
          <div className="border-t border-line p-3">
            {open ? (
              <PaymentForm
                orderId={orderId}
                suggested={money.balance}
                orderedAt={money.orderedAt}
                onSaved={(m) => {
                  update(m);
                  setOpen(false);
                }}
                onCancel={() => setOpen(false)}
              />
            ) : (
              <Button type="button" size="sm" variant={money.balance > 0 ? "primary" : "secondary"} onClick={() => setOpen(true)}>
                Record payment
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/** Today → the real time now; an earlier day → noon of that day. */
function paidAtIso(day: string) {
  return day === today() ? new Date().toISOString() : new Date(`${day}T12:00:00`).toISOString();
}

/** Amount (pre-filled with what is owed), method, date. Used on the order page and at delivery. */
export function PaymentForm({
  orderId,
  suggested,
  orderedAt,
  onSaved,
  onCancel,
  saveLabel = "Save payment"
}: {
  orderId: string;
  suggested: number;
  /** When the order was taken: no payment is earlier. */
  orderedAt?: string;
  onSaved: (m: MoneyState) => void;
  onCancel?: () => void;
  saveLabel?: string;
}) {
  const [amount, setAmount] = useState(suggested > 0 ? String(Math.round(suggested)) : "");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [paidAt, setPaidAt] = useState(() => today());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Kept until it saves, so pressing again after a time-out takes the money once.
  const [requestId] = useState(newRequestId);

  async function save() {
    const value = Number(amount);
    if (!(value > 0)) {
      setErr("Enter an amount above 0");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const m = await apiJson<MoneyState>(`/api/payments/order/${encodeURIComponent(orderId)}`, {
        method: "POST",
        body: JSON.stringify({ amount: value, method, paidAt: paidAtIso(paidAt), note, clientRequestId: requestId })
      });
      onSaved(m);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not save the payment");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
        <label className="block">
          <span className="ui-label">Amount (ETB)</span>
          <input className="ui-input tabular" type="number" min={1} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="block">
          <span className="ui-label">Paid by</span>
          <Select className="ui-input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {PAYMENT_METHODS.map((m) => (
              <option key={m.value} value={m.value} data-icon={m.icon}>
                {m.label}
              </option>
            ))}
          </Select>
        </label>
        <label className="col-span-2 block lg:col-span-1">
          <span className="ui-label">Date</span>
          <DateField className="ui-input" value={paidAt} required min={orderedAt ? dayOf(orderedAt) : undefined} max={today()} onChange={(e) => setPaidAt(e.target.value)} />
        </label>
      </div>
      <label className="block">
        <span className="ui-label">Note (optional)</span>
        <input className="ui-input" value={note} maxLength={200} placeholder="e.g. receipt number" onChange={(e) => setNote(e.target.value)} />
      </label>
      {err && <p className="text-sm text-red-700">{err}</p>}
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : saveLabel}
        </Button>
        {onCancel && (
          <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}
