import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import { apiJson, describeApiError } from "@/lib/api";
import { formatDate, formatMoney, labelBarcode } from "@/lib/format";
import { PageHeader, ErrorState, EmptyState, Skeleton } from "@/components/ui/PageHeader";
import { FilterChips } from "@/components/ui/FilterChips";
import { Button } from "@/components/ui/Button";
import { SmartImage } from "@/components/SmartImage";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { canSeeMoney, canWriteOrders } from "@/lib/roles";

type Status = "in_production" | "in_stock" | "sold";

interface Piece {
  _id: string;
  orderId: string;
  itemIndex: number;
  barcodeValue: string;
  clothingType: string;
  audience?: string;
  size?: string;
  length?: string;
  fabricType?: string;
  color?: string;
  notes?: string;
  /** Absent for logins that see no money (the manager). */
  unitPrice?: number;
  photo: string | null;
  status: Status;
  soldAt: string | null;
  createdAt: string;
  targetDate: string;
}

const STATUS_TEXT: Record<Status, string> = {
  in_stock: "In stock",
  in_production: "Being made",
  sold: "Sold"
};

function who(a?: string) {
  if (a === "men") return "Men";
  if (a === "women") return "Women";
  if (a === "kids_boy") return "Boy";
  if (a === "kids_girl") return "Girl";
  return "";
}

function clean(v?: string) {
  return v && v !== "unspecified" ? v : "";
}

/** Ready-made pieces made in the workshop for the showroom. */
export function StockPage() {
  const { user } = useAuth();
  const { push } = useToast();
  const money = canSeeMoney(user?.role);
  const [data, setData] = useState<{ pieces: Piece[]; counts: Record<Status, number> } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Status | "all">("in_stock");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    try {
      const d = await apiJson<{ pieces: Piece[]; counts: Record<Status, number> }>("/api/stock");
      setData(d);
      // Nothing finished yet: open on everything rather than an empty list.
      if (!d.counts.in_stock) setTab((t) => (t === "in_stock" ? "all" : t));
      setErr(null);
    } catch (e) {
      setErr(describeApiError(e, "Could not load ready-made stock"));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    return data.pieces.filter((p) => {
      if (tab !== "all" && p.status !== tab) return false;
      if (!needle) return true;
      return [p.clothingType, p.color, p.fabricType, p.orderId, p.barcodeValue, who(p.audience)]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(needle));
    });
  }, [data, tab, q]);

  async function savePrice(p: Piece, price: number) {
    try {
      await apiJson(`/api/stock/items/${p._id}/price`, { method: "PATCH", body: JSON.stringify({ price }) });
      setData((d) => (d ? { ...d, pieces: d.pieces.map((x) => (x._id === p._id ? { ...x, unitPrice: price } : x)) } : d));
      push(`${p.clothingType}: ${formatMoney(price)}. Reprint its label if it is already stuck on.`, "ok");
    } catch (e) {
      push(describeApiError(e, "Could not save the price"), "err");
    }
  }

  const counts = data?.counts;
  const stockValue = money && data ? data.pieces.filter((p) => p.status === "in_stock").reduce((s, p) => s + (p.unitPrice || 0), 0) : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Ready-made"
        description={
          counts
            ? `${counts.in_stock} in stock${money && stockValue ? ` (${formatMoney(stockValue)})` : ""} · ${counts.in_production} being made · ${counts.sold} sold`
            : "Pieces made in the workshop for the showroom."
        }
        actions={
          canWriteOrders(user?.role) ? (
            <Link to="/orders/new?for=stock">
              <Button>Make for stock</Button>
            </Link>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <FilterChips
          ariaLabel="Ready-made filter"
          value={tab}
          onChange={setTab}
          options={[
            { id: "in_stock", label: `In stock${counts ? ` (${counts.in_stock})` : ""}` },
            { id: "in_production", label: `Being made${counts ? ` (${counts.in_production})` : ""}` },
            { id: "sold", label: `Sold${counts ? ` (${counts.sold})` : ""}` },
            { id: "all", label: "All" }
          ]}
        />
        <input
          className="ui-input mt-0 max-w-xs"
          placeholder="Type, colour, fabric or code…"
          aria-label="Search ready-made"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      {err && !data ? (
        <ErrorState message={err} onRetry={load} />
      ) : !data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <EmptyState
          title={data.pieces.length ? "Nothing here" : "No ready-made pieces yet"}
          body={
            data.pieces.length
              ? "Try another filter or search."
              : "Make pieces for the showroom with “Make for stock”. They go through the normal steps and appear here."
          }
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((p) => (
            <PieceCard key={p._id} piece={p} money={money} onPrice={savePrice} />
          ))}
        </ul>
      )}
    </div>
  );
}

function PieceCard({ piece: p, money, onPrice }: { piece: Piece; money: boolean; onPrice: (p: Piece, price: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [price, setPrice] = useState(String(p.unitPrice || ""));
  const code = labelBarcode(p.orderId, p.itemIndex, p.barcodeValue);
  const specs = [who(p.audience), p.length === "full" ? "Full length" : p.length === "short" ? "Short" : "", clean(p.color), clean(p.fabricType)]
    .filter(Boolean)
    .join(" · ");

  return (
    <li className="flex gap-3 rounded-control border border-line bg-surface p-3">
      <Link to={`/garments/${p._id}`} className="block h-24 w-20 shrink-0 overflow-hidden rounded-control bg-canvas">
        {p.photo ? (
          <SmartImage src={p.photo} alt={p.clothingType} className="h-full w-full object-cover" />
        ) : (
          <span className="flex h-full items-center justify-center text-[11px] text-ink-faint">No photo</span>
        )}
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <Link to={`/garments/${p._id}`} className="truncate text-sm font-semibold text-ink hover:text-accent">
            {p.clothingType}
          </Link>
          <span
            className={clsx(
              "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1",
              p.status === "in_stock" && "bg-accent-soft text-accent ring-accent/20",
              p.status === "in_production" && "bg-canvas text-ink-muted ring-line",
              p.status === "sold" && "bg-canvas text-ink-faint ring-line"
            )}
          >
            {STATUS_TEXT[p.status]}
          </span>
        </div>
        {specs && <p className="truncate text-xs text-ink-muted">{specs}</p>}
        <p className="font-mono text-[11px] text-ink-faint">{code}</p>
        {p.status === "in_production" && (
          <p className="text-[11px] text-ink-muted">Ready by {formatDate(p.targetDate)}</p>
        )}
        {p.status === "sold" && p.soldAt && <p className="text-[11px] text-ink-muted">Sold {formatDate(p.soldAt)}</p>}

        {money && (
          <div className="mt-2">
            {editing ? (
              <form
                className="flex gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = Number(price);
                  if (!Number.isFinite(v) || v < 0) return;
                  onPrice(p, v);
                  setEditing(false);
                }}
              >
                <input
                  autoFocus
                  className="ui-input mt-0 h-9 w-28 tabular"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label={`Price for ${p.clothingType} ${code}`}
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
                <Button type="submit" size="sm">
                  Save
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              </form>
            ) : (
              <div className="flex items-center gap-2">
                <span className={clsx("whitespace-nowrap text-base font-semibold tabular", p.unitPrice ? "text-ink" : "text-urgent")}>
                  {p.unitPrice ? formatMoney(p.unitPrice) : "No price yet"}
                </span>
                {p.status !== "sold" && (
                  <button type="button" className="text-xs font-semibold text-accent" onClick={() => setEditing(true)}>
                    {p.unitPrice ? "Change" : "Set price"}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        <Link
          to={`/orders/${encodeURIComponent(p.orderId)}/print-labels`}
          className="mt-1 inline-block text-[11px] font-semibold text-accent"
        >
          Print label
        </Link>
      </div>
    </li>
  );
}
