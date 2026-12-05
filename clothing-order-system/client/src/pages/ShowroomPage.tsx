import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import { apiJson, ApiError, describeApiError } from "@/lib/api";
import { formatDate, formatMoney, productionStatusLabel, shortOrderId } from "@/lib/format";
import { PAYMENT_METHODS, methodLabel, type PaymentMethod } from "@/lib/payments";
import { PageHeader, Skeleton } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { SmartImage } from "@/components/SmartImage";
import { SpecSheet } from "@/components/SpecSheet";
import { CameraScanPane } from "@/components/CameraScanPane";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { canSeeMoney, hasSalesRights } from "@/lib/roles";
import type { OrderItem } from "@/lib/types";

type PieceStatus = "in_production" | "in_stock" | "sold";

interface Piece {
  _id: string;
  barcodeValue: string;
  clothingType: string;
  clothingCode?: string;
  audience?: string;
  size?: string;
  length?: string;
  fabricType?: string;
  color?: string;
  innerFabricColor?: string;
  neckType?: string;
  handType?: string;
  measurements?: OrderItem["measurements"] | null;
  notes?: string;
  /** Absent for logins that see no money. */
  unitPrice?: number;
  photos: string[];
  status: PieceStatus;
  sale: { saleNo: string; soldAt: string; soldPrice?: number } | null;
}

interface OrderInfo {
  orderId: string;
  forStock: boolean;
  productionStatus: string;
  dueDate: string;
  priority: string;
  customer: { _id: string; name: string; phone: string } | null;
  balance?: number;
}

type Lookup =
  | { kind: "ready_made" | "custom"; order: OrderInfo; piece: Piece }
  | { kind: "ready_made_batch" | "custom"; order: OrderInfo; pieces: Piece[] };

interface Sale {
  _id: string;
  saleNo: string;
  saleTotal?: number;
  method: string;
  customerName: string;
  soldAt: string;
  soldBy: string | null;
  pieces: Array<{ _id: string; barcodeValue: string; clothingType: string; color: string; soldPrice?: number }>;
}

/** The spec sheet reads garment fields; a piece has the same ones. */
function specOf(p: Piece) {
  return { ...p, measurements: p.measurements || undefined } as unknown as Partial<OrderItem>;
}

function who(a?: string) {
  return a === "men" ? "Men" : a === "women" ? "Women" : a === "kids_boy" ? "Boy" : a === "kids_girl" ? "Girl" : "";
}

function clean(v?: string) {
  return v && v !== "unspecified" ? v : "";
}

function pieceLine(p: Pick<Piece, "audience" | "color" | "fabricType" | "length">) {
  return [who(p.audience), p.length === "full" ? "Full length" : p.length === "short" ? "Short" : "", clean(p.color), clean(p.fabricType)]
    .filter(Boolean)
    .join(", ");
}

/**
 * The showroom: scan any label. A ready-made piece shows its price and can be
 * added to a sale; a customer's garment shows whose it is and is never for sale.
 */
export function ShowroomPage() {
  const { user } = useAuth();
  const { push } = useToast();
  const money = canSeeMoney(user?.role);
  const canSell = hasSalesRights(user?.role);
  const inputRef = useRef<HTMLInputElement>(null);

  const [code, setCode] = useState("");
  const [found, setFound] = useState<Lookup | null>(null);
  const [lookErr, setLookErr] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [camera, setCamera] = useState(false);

  const [basket, setBasket] = useState<Piece[]>([]);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [buyer, setBuyer] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [selling, setSelling] = useState(false);
  const [lastSale, setLastSale] = useState<Sale | null>(null);

  const [shelf, setShelf] = useState<Piece[] | null>(null);
  const [today, setToday] = useState<{ sales: Sale[]; saleTotal?: number } | null>(null);

  const loadShelf = useCallback(async () => {
    try {
      const r = await apiJson<{ pieces: Array<Piece & { photo?: string | null }> }>("/api/showroom/pieces");
      setShelf(r.pieces.map((p) => ({ ...p, photos: p.photo ? [p.photo] : [], sale: null })));
    } catch {
      setShelf([]);
    }
  }, []);

  const loadToday = useCallback(async () => {
    if (!money) return;
    try {
      setToday(await apiJson("/api/showroom/sales/today"));
    } catch {
      setToday({ sales: [] });
    }
  }, [money]);

  useEffect(() => {
    loadShelf();
    loadToday();
    inputRef.current?.focus();
  }, [loadShelf, loadToday]);

  const look = useCallback(async (raw: string) => {
    const v = raw.trim();
    if (!v) return;
    setLooking(true);
    setLookErr(null);
    try {
      setFound(await apiJson<Lookup>(`/api/showroom/lookup?code=${encodeURIComponent(v)}`));
      setLastSale(null);
    } catch (e) {
      setFound(null);
      setLookErr(e instanceof ApiError ? e.message : "Could not look that up");
    } finally {
      setLooking(false);
      setCode("");
      inputRef.current?.focus();
    }
  }, []);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void look(code);
  }

  function add(p: Piece) {
    setBasket((b) => (b.some((x) => x._id === p._id) ? b : [...b, p]));
    setLastSale(null);
  }

  async function sell() {
    if (!basket.length) return;
    setSelling(true);
    try {
      const sale = await apiJson<Sale>("/api/showroom/sales", {
        method: "POST",
        body: JSON.stringify({
          itemIds: basket.map((p) => p._id),
          method,
          customerName: buyer,
          customerPhone: buyerPhone
        })
      });
      setLastSale(sale);
      push(`Sold · ${sale.saleNo}`, "ok");
      setBasket([]);
      setBuyer("");
      setBuyerPhone("");
      setFound(null);
      loadShelf();
      loadToday();
    } catch (e) {
      push(describeApiError(e, "Could not record the sale"), "err");
    } finally {
      setSelling(false);
      inputRef.current?.focus();
    }
  }

  const basketTotal = basket.reduce((s, p) => s + (p.unitPrice || 0), 0);
  const inBasket = (id: string) => basket.some((p) => p._id === id);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Showroom"
        description="Scan a label. A ready-made piece shows its price and can be sold. A customer's garment shows whose it is."
      />

      <div className="grid gap-5 xl:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-4">
          <form onSubmit={onSubmit} className="flex gap-2">
            <input
              ref={inputRef}
              className="ui-input mt-0 h-12 flex-1 font-mono text-base"
              placeholder="Scan or type a code, e.g. ORD-1017-1"
              aria-label="Label code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="off"
            />
            <Button type="submit" disabled={looking || !code.trim()}>
              {looking ? "Looking…" : "Find"}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setCamera((c) => !c)} aria-pressed={camera}>
              {camera ? "Close camera" : "Camera"}
            </Button>
          </form>
          {camera && (
            <div className="max-w-md">
              <CameraScanPane onDecoded={(c) => void look(c)} />
            </div>
          )}

          {lookErr && (
            <p role="alert" className="rounded-control border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {lookErr}
            </p>
          )}

          {lastSale && <SaleDone sale={lastSale} money={money} />}

          {found && (
            <Result
              found={found}
              money={money}
              canSell={canSell}
              inBasket={inBasket}
              onAdd={add}
            />
          )}

          {!found && !lastSale && !lookErr && (
            <Shelf pieces={shelf} money={money} canSell={canSell} inBasket={inBasket} onAdd={add} />
          )}
        </div>

        <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          {canSell && (
            <section aria-label="Sale" className="rounded-control border border-line bg-surface">
              <div className="flex items-baseline justify-between border-b border-line px-4 py-3">
                <h2 className="text-sm font-semibold text-ink">Sale</h2>
                {basket.length > 0 && (
                  <button type="button" className="text-xs text-ink-muted hover:text-ink" onClick={() => setBasket([])}>
                    Clear
                  </button>
                )}
              </div>
              {basket.length === 0 ? (
                <p className="px-4 py-6 text-sm text-ink-muted">Scan a ready-made piece and add it here.</p>
              ) : (
                <>
                  <ul className="divide-y divide-line">
                    {basket.map((p) => (
                      <li key={p._id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-ink">{p.clothingType}</p>
                          <p className="truncate font-mono text-[11px] text-ink-faint">{p.barcodeValue}</p>
                        </div>
                        <span className="tabular text-ink">{formatMoney(p.unitPrice)}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${p.clothingType} ${p.barcodeValue}`}
                          className="h-8 w-8 rounded-control text-ink-muted hover:bg-canvas hover:text-ink"
                          onClick={() => setBasket((b) => b.filter((x) => x._id !== p._id))}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="space-y-3 border-t border-line px-4 py-3">
                    <div className="flex items-baseline justify-between">
                      <span className="text-sm text-ink-muted">Total</span>
                      <span className="text-2xl font-semibold tabular text-ink">{formatMoney(basketTotal)}</span>
                    </div>
                    <fieldset>
                      <legend className="mb-1.5 text-xs text-ink-muted">Paid by</legend>
                      <div className="flex flex-wrap gap-1.5">
                        {PAYMENT_METHODS.map((m) => (
                          <button
                            key={m.value}
                            type="button"
                            aria-pressed={method === m.value}
                            onClick={() => setMethod(m.value)}
                            className={clsx(
                              "min-h-10 rounded-control px-3 text-xs",
                              method === m.value ? "bg-accent text-white" : "bg-canvas text-ink-muted ring-1 ring-line hover:text-ink"
                            )}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        className="ui-input mt-0"
                        placeholder="Buyer (optional)"
                        aria-label="Buyer name (optional)"
                        value={buyer}
                        onChange={(e) => setBuyer(e.target.value)}
                      />
                      <input
                        className="ui-input mt-0"
                        placeholder="Phone (optional)"
                        aria-label="Buyer phone (optional)"
                        inputMode="tel"
                        value={buyerPhone}
                        onChange={(e) => setBuyerPhone(e.target.value)}
                      />
                    </div>
                    <Button type="button" className="w-full" size="lg" disabled={selling} onClick={() => void sell()}>
                      {selling ? "Selling…" : `Sell ${basket.length} piece${basket.length === 1 ? "" : "s"} · ${formatMoney(basketTotal)}`}
                    </Button>
                  </div>
                </>
              )}
            </section>
          )}

          {money && <Today today={today} />}
        </aside>
      </div>
    </div>
  );
}

/** The scan result. One piece reads like its swing tag; a custom order is plainly not for sale. */
function Result({
  found,
  money,
  canSell,
  inBasket,
  onAdd
}: {
  found: Lookup;
  money: boolean;
  canSell: boolean;
  inBasket: (id: string) => boolean;
  onAdd: (p: Piece) => void;
}) {
  const o = found.order;
  if (found.kind === "custom") {
    const pieces = "piece" in found ? [found.piece] : found.pieces;
    return (
      <section className="overflow-hidden rounded-control border-2 border-ink bg-surface">
        <div className="bg-ink px-5 py-3 text-white">
          <p className="text-lg font-semibold">Custom order · not for sale</p>
          <p className="text-sm text-white/80">
            Made for {o.customer?.name || "a customer"}
            {o.customer?.phone ? `, ${o.customer.phone}` : ""}
          </p>
        </div>
        <div className="space-y-4 p-5">
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <Fact k="Order">
              <Link to={`/orders/${encodeURIComponent(o.orderId)}`} className="font-medium text-accent">
                {shortOrderId(o.orderId)}
              </Link>
            </Fact>
            <Fact k="Order status">{productionStatusLabel(o.productionStatus)}</Fact>
            <Fact k="Due">{formatDate(o.dueDate)}</Fact>
            {money && o.balance != null && <Fact k="Balance">{o.balance > 0 ? `${formatMoney(o.balance)} to pay` : "Paid"}</Fact>}
          </dl>
          {pieces.map((p) => (
            <div key={p._id} className="border-t border-line pt-4">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <p className="font-semibold text-ink">{p.clothingType}</p>
                <span className="text-xs text-ink-muted">
                  {p.status === "sold" ? "Given to the customer" : p.status === "in_stock" ? "Finished" : "Not finished yet"}
                </span>
              </div>
              <SpecSheet item={specOf(p)} />
            </div>
          ))}
          <p className="text-xs text-ink-muted">
            To give it to the customer, scan the order label in the{" "}
            <Link to="/scan" className="font-semibold text-accent">
              Scanner
            </Link>
            .
          </p>
        </div>
      </section>
    );
  }

  const pieces = "piece" in found ? [found.piece] : found.pieces;
  return (
    <div className="space-y-4">
      {pieces.map((p) => (
        <Tag key={p._id} piece={p} money={money} canSell={canSell} added={inBasket(p._id)} onAdd={onAdd} />
      ))}
    </div>
  );
}

/** A ready-made piece, set like the swing tag on the garment. */
function Tag({
  piece: p,
  money,
  canSell,
  added,
  onAdd
}: {
  piece: Piece;
  money: boolean;
  canSell: boolean;
  added: boolean;
  onAdd: (p: Piece) => void;
}) {
  const sellable = p.status === "in_stock" && (p.unitPrice || 0) > 0;
  return (
    <section className="grid overflow-hidden rounded-control border border-line bg-surface sm:grid-cols-[13rem_1fr]">
      <div className="relative bg-canvas sm:min-h-[15rem]">
        {p.photos[0] ? (
          <SmartImage src={p.photos[0]} alt={p.clothingType} className="h-56 w-full object-cover sm:h-full" />
        ) : (
          <div className="flex h-40 items-center justify-center text-sm text-ink-faint sm:h-full">No photo</div>
        )}
      </div>
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xl font-semibold text-ink">{p.clothingType}</p>
            <p className="text-sm text-ink-muted">{pieceLine(p) || "Ready-made"}</p>
            <p className="mt-1 font-mono text-xs text-ink-faint">{p.barcodeValue}</p>
          </div>
          {money && (
            <div className="relative rounded-md border-2 border-accent bg-accent-soft py-2 pl-7 pr-4 text-accent">
              <span aria-hidden className="absolute left-2.5 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 border-accent bg-surface" />
              <p className="whitespace-nowrap text-2xl font-semibold tabular leading-none sm:text-3xl">{p.unitPrice ? formatMoney(p.unitPrice) : "No price"}</p>
            </div>
          )}
        </div>

        {p.status === "sold" ? (
          <p className="rounded-control bg-canvas px-3 py-2 text-sm text-ink-muted">
            Sold{p.sale ? ` on ${formatDate(p.sale.soldAt)} · ${p.sale.saleNo}` : ""}.
          </p>
        ) : p.status === "in_production" ? (
          <p className="rounded-control bg-canvas px-3 py-2 text-sm text-ink-muted">Still being made — not ready to sell.</p>
        ) : !p.unitPrice && money ? (
          <p className="rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-900">
            No price yet. Set it on the{" "}
            <Link to="/stock" className="font-semibold underline">
              Ready-made
            </Link>{" "}
            page.
          </p>
        ) : null}

        {canSell && sellable && (
          <Button type="button" size="lg" disabled={added} onClick={() => onAdd(p)}>
            {added ? "In the sale" : "Add to sale"}
          </Button>
        )}

        <details className="text-sm">
          <summary className="cursor-pointer text-ink-muted">Measurements and style</summary>
          <div className="mt-3">
            <SpecSheet item={specOf(p)} />
          </div>
        </details>
      </div>
    </section>
  );
}

function Shelf({
  pieces,
  money,
  canSell,
  inBasket,
  onAdd
}: {
  pieces: Piece[] | null;
  money: boolean;
  canSell: boolean;
  inBasket: (id: string) => boolean;
  onAdd: (p: Piece) => void;
}) {
  if (!pieces) return <Skeleton className="h-40" />;
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-ink">On the shelf ({pieces.length})</h2>
      {pieces.length === 0 ? (
        <p className="rounded-control border border-dashed border-line px-4 py-8 text-center text-sm text-ink-muted">
          No finished ready-made pieces. Make some under{" "}
          <Link to="/stock" className="font-semibold text-accent">
            Ready-made
          </Link>
          .
        </p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {pieces.map((p) => (
            <li key={p._id} className="flex items-center gap-3 rounded-control border border-line bg-surface p-2.5">
              <div className="h-14 w-12 shrink-0 overflow-hidden rounded bg-canvas">
                {p.photos[0] && <SmartImage src={p.photos[0]} alt={p.clothingType} className="h-full w-full object-cover" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{p.clothingType}</p>
                <p className="truncate text-xs text-ink-muted">{pieceLine(p)}</p>
                {money && (
                  <p className="text-sm font-semibold tabular text-ink">{p.unitPrice ? formatMoney(p.unitPrice) : "No price"}</p>
                )}
              </div>
              {canSell && (p.unitPrice || 0) > 0 && (
                <Button type="button" size="sm" variant="secondary" disabled={inBasket(p._id)} onClick={() => onAdd(p)}>
                  {inBasket(p._id) ? "Added" : "Add"}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SaleDone({ sale, money }: { sale: Sale; money: boolean }) {
  return (
    <section role="status" className="rounded-control border border-accent/30 bg-accent-soft px-5 py-4 text-accent">
      <p className="text-lg font-semibold">
        Sold · {sale.saleNo}
        {money && sale.saleTotal != null ? ` · ${formatMoney(sale.saleTotal)}` : ""}
      </p>
      <p className="text-sm">
        {sale.pieces.map((p) => p.clothingType).join(", ")} · {methodLabel(sale.method)}
        {sale.customerName ? ` · ${sale.customerName}` : ""}
      </p>
      <p className="mt-1 text-xs">Scan the next piece.</p>
    </section>
  );
}

function Today({ today }: { today: { sales: Sale[]; saleTotal?: number } | null }) {
  return (
    <section aria-label="Today's sales" className="rounded-control border border-line bg-surface">
      <div className="flex items-baseline justify-between border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold text-ink">Today's sales</h2>
        {today?.saleTotal != null && today.sales.length > 0 && (
          <span className="text-sm font-semibold tabular text-ink">{formatMoney(today.saleTotal)}</span>
        )}
      </div>
      {!today ? (
        <Skeleton className="m-4 h-12" />
      ) : today.sales.length === 0 ? (
        <p className="px-4 py-5 text-sm text-ink-muted">Nothing sold yet today.</p>
      ) : (
        <ul className="divide-y divide-line">
          {today.sales.map((s) => (
            <li key={s._id} className="px-4 py-2.5 text-sm">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-medium text-ink">{s.saleNo}</span>
                <span className="tabular text-ink">{formatMoney(s.saleTotal)}</span>
              </div>
              <p className="truncate text-xs text-ink-muted">
                {s.pieces.map((p) => p.clothingType).join(", ")} · {methodLabel(s.method)}
                {s.soldBy ? ` · ${s.soldBy}` : ""} ·{" "}
                {new Date(s.soldAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Fact({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{k}</dt>
      <dd className="mt-0.5 text-ink">{children}</dd>
    </div>
  );
}
