import { useEffect, useState } from "react";
import { useChangedCount } from "@/hooks/useChanged";
import { Link } from "react-router-dom";
import { apiJson, ApiError } from "@/lib/api";
import { formatDate, formatMoney, productionStatusLabel, shortOrderId } from "@/lib/format";
import { PageHeader, ErrorState, EmptyState, Skeleton } from "@/components/ui/PageHeader";

type OwedRow = {
  orderId: string;
  createdAt: string;
  requiredCompletionDate: string;
  productionStatus: string;
  customer: { _id: string; name: string; phone: string; trusted: boolean } | null;
  totalAgreedPrice: number;
  paid: number;
  balance: number;
  handedOver: number;
  garments: number;
  lastPaymentAt: string | null;
};

/** Everyone who still owes money, oldest order first — delivered and part-delivered orders included. */
export function OwedPage() {
  const [data, setData] = useState<{ rows: OwedRow[]; total: number | null } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const changed = useChangedCount();
  useEffect(() => {
    apiJson<{ rows: OwedRow[]; total: number | null }>("/api/payments/owed")
      .then((d) => {
        setData(d);
        setErr(null);
      })
      .catch((e) => setErr(e instanceof ApiError ? e.message : "Could not load"));
  }, [changed]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Owed"
        description={
          data
            ? `${data.rows.length} orders still owe money` + (data.total != null ? ` · ${formatMoney(data.total)} to collect` : "")
            : "Money still to collect"
        }
      />
      {err && <ErrorState message={err} />}
      {!data && !err && <Skeleton className="h-40" />}
      {data && data.rows.length === 0 && <EmptyState title="Nothing owed" body="Every order is paid in full." />}
      {data && data.rows.length > 0 && (
        <ul className="overflow-hidden divide-y divide-line rounded-2xl border border-line bg-surface">
          {data.rows.map((r) => {
            const withCustomer = r.productionStatus === "delivered" || r.handedOver > 0;
            return (
              <li key={r.orderId}>
                <Link to={`/orders/${encodeURIComponent(r.orderId)}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-canvas">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">
                      {r.customer?.name || "—"}
                      {r.customer?.trusted && <span className="ml-2 text-xs font-normal text-ink-muted">trusted</span>}
                    </p>
                    <p className="text-xs text-ink-muted">
                      <span className="font-mono">{shortOrderId(r.orderId)}</span> · {r.customer?.phone} · ordered {formatDate(r.createdAt)}
                    </p>
                    <p className={withCustomer ? "text-xs font-medium text-amber-800" : "text-xs text-ink-muted"}>
                      {r.productionStatus === "delivered"
                        ? "Delivered"
                        : r.handedOver > 0
                          ? `${r.handedOver} of ${r.garments} handed over`
                          : productionStatusLabel(r.productionStatus)}
                      {r.lastPaymentAt ? ` · last paid ${formatDate(r.lastPaymentAt)}` : " · nothing paid yet"}
                    </p>
                  </div>
                  <div className="sm:text-right">
                    <p className="font-semibold tabular text-red-700">{formatMoney(r.balance)}</p>
                    <p className="text-xs text-ink-muted">
                      paid {formatMoney(r.paid)} of {formatMoney(r.totalAgreedPrice)}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
