import { tr } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { apiJson, describeApiError } from "@/lib/api";
import type { OffSiteTrip, OrderItem } from "@/lib/types";
import { formatDate, shortOrderId, stageLabel, typeName } from "@/lib/format";
import { PageHeader, EmptyState, ErrorState, Skeleton, Badge } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { LabelCard } from "@/components/LabelCard";
import { PageSizeStyle, PrintModeToggle, PrintSheet, usePrintMode } from "./PrintLabelsPage";
import type { Label } from "@/lib/labels";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useToast } from "@/context/ToastContext";
import clsx from "clsx";

type Row = {
  itemId: string;
  code: string;
  orderId: string;
  customer: { name: string; phone: string };
  clothingType: string;
  itemKind: string;
  measurements: OrderItem["measurements"] | null;
  notes: string;
  due: string;
  priority: string;
  outsourced: boolean;
  trip: OffSiteTrip | null;
  message: string;
  /** Design / reference photos for the maker (also linked in the message). */
  pictures?: Array<{ url: string; category: string; caption: string }>;
  /** To send only: the steps this trip covers. */
  offSiteFor?: string[];
};

/** Short size line to match a returned garment by hand. */
function sizes(m: Row["measurements"]) {
  if (!m) return "";
  return [
    m.waist && `Waist ${m.waist}`,
    (m.inseam || "") && `Height ${m.inseam}`,
    m.vest && `Hip ${m.vest}`,
    m.thigh && `Thigh ${m.thigh}`,
    m.rise && `Patlet ${m.rise}`,
    m.hem && `Veil ${m.hem}`,
    m.breast ? `Breast ${m.breast}` : m.chest && `Chest ${m.chest}`,
    m.neck && `Neck ${m.neck}`,
    m.shoulder && `Shoulder ${m.shoulder}`,
    m.arm && `Arm ${m.arm}`,
    m.bicep && `Upper arm ${m.bicep}`,
    m.wrist && `Wrist ${m.wrist}`,
    m.height && `Length ${m.height}`
  ]
    .filter(Boolean)
    .join(" · ");
}

function telegramLink(text: string) {
  const [first, ...rest] = text.split("\n");
  return `https://t.me/share/url?url=${encodeURIComponent(first)}&text=${encodeURIComponent(rest.join("\n"))}`;
}

/**
 * Identical pieces of one order that go to the same maker for the same work are
 * one card ("6 × Shirt"). Pieces that come back needing their own printed label
 * (made entirely outside) and parts of a garment stay single.
 */
function groupRows(rows: Row[]): Row[][] {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const single = r.outsourced || r.itemKind === "part";
    const key = single
      ? `one:${r.itemId}`
      : [
          r.orderId,
          r.clothingType,
          (r.offSiteFor || []).join("+"),
          sizes(r.measurements),
          r.trip?.handlerName || "",
          r.trip?.expectedReturnAt || ""
        ].join("|");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }
  return [...groups.values()];
}

/** The maker reads it in the language the app is in. */
const said = (m: string) => m.split("\n").map(tr).join("\n");

/** One message for a stack of identical pieces: every code, one set of details. */
function combinedRow(rows: Row[]): Row {
  if (rows.length === 1) return rows[0];
  const first = rows[0];
  const codes = rows.map((r) => r.code).join(", ");
  const lines = first.message.split("\n");
  lines[0] = `${rows.length} × ${typeName(first.clothingType)} · ${first.customer.name || "Customer"} · ${codes}`;
  const last = lines.length - 1;
  if (/^Please write /.test(lines[last])) lines[last] = "Please write each code on its garment.";
  return { ...first, code: codes, message: lines.join("\n") };
}

const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

/**
 * Garments with outside makers. Trousers are made entirely outside: they are
 * sent by message (no scan) and get their label printed when they come back.
 */
export function OffSitePage() {
  const { push } = useToast();
  const [data, setData] = useState<{ away: Row[]; toSend: Row[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sending, setSending] = useState<Row[] | null>(null);
  const [form, setForm] = useState({ name: "", phone: "", due: "" });
  /** Registered outside makers: paid from their own pay log. */
  const [makers, setMakers] = useState<Array<{ _id: string; name: string; phone: string }>>([]);
  useEffect(() => {
    apiJson<Array<{ _id: string; name: string; phone: string }>>("/api/off-site/makers").then(setMakers).catch(() => {});
  }, []);
  /** A new name is saved as a maker when sending, so it can be paid and called. */
  const [saveMaker, setSaveMaker] = useState(true);
  const matchedMaker = makers.find((m) => m.name.trim().toLowerCase() === form.name.trim().toLowerCase()) || null;
  async function registerMaker() {
    const m = await apiJson<{ _id: string; name: string; phone: string }>("/api/off-site/makers", {
      method: "POST",
      body: JSON.stringify({ name: form.name.trim(), phone: form.phone.trim() })
    });
    setMakers((list) => [...list, m]);
    return m;
  }
  const [messageFor, setMessageFor] = useState<Row | null>(null);
  const [returned, setReturned] = useState<Label | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [mode, setMode] = usePrintMode();
  // From the scanner: /off-site?send=<itemId> opens that garment's send form.
  const [params, setParams] = useSearchParams();
  const sendParam = params.get("send");
  const opened = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await apiJson<{ away: Row[]; toSend: Row[] }>("/api/off-site"));
      setErr(null);
    } catch (e) {
      setErr(describeApiError(e, "Could not load off-site work"));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useLiveRefresh(load, 30000);

  const match = useCallback(
    (r: Row) => {
      const t = q.trim().toLowerCase();
      if (!t) return true;
      return [r.code, r.orderId, r.customer.name, r.clothingType, r.trip?.handlerName, sizes(r.measurements)].some((v) =>
        String(v || "").toLowerCase().includes(t)
      );
    },
    [q]
  );

  useEffect(() => {
    if (!data || !sendParam || opened.current === sendParam) return;
    opened.current = sendParam;
    const row = data.toSend.find((r) => r.itemId === sendParam);
    if (row) {
      startSend(groupRows(data.toSend).find((g) => g.some((r) => r.itemId === sendParam)) || [row]);
      requestAnimationFrame(() =>
        document.getElementById(`send-${(groupRows(data.toSend).find((g) => g.some((r) => r.itemId === sendParam)) || [row])[0].itemId}`)?.scrollIntoView({ behavior: "smooth", block: "center" })
      );
    } else if (data.away.some((r) => r.itemId === sendParam)) {
      push("It is already away", "ok");
    }
    setParams((p) => {
      p.delete("send");
      return p;
    }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, sendParam]);

  const toSend = (data?.toSend || []).filter(match);
  const toSendStacks = groupRows(toSend);
  const awayGroups = useMemo(() => {
    const groups = new Map<string, Row[]>();
    for (const r of (data?.away || []).filter(match)) {
      const who = r.trip?.handlerName?.trim() || "No name recorded";
      if (!groups.has(who)) groups.set(who, []);
      groups.get(who)!.push(r);
    }
    return [...groups.entries()].map(([who, rows]) => [who, groupRows(rows)] as const);
  }, [data, match]);
  const knownMakers = useMemo(
    () => [...new Set((data?.away || []).map((r) => r.trip?.handlerName?.trim()).filter(Boolean) as string[])],
    [data]
  );

  function startSend(rows: Row[]) {
    setSending(rows);
    setForm({ name: knownMakers[0] || "", phone: "", due: rows[0].due ? String(rows[0].due).slice(0, 10) : "" });
  }

  async function confirmSend() {
    if (!sending) return;
    setBusy(sending[0].itemId);
    try {
      const sent: Row[] = [];
      const maker = matchedMaker || (saveMaker && form.name.trim() ? await registerMaker() : null);
      for (const r of sending) {
        const res = await apiJson<{ row: Row }>(`/api/off-site/items/${r.itemId}/send`, {
          method: "POST",
          body: JSON.stringify({
            offSiteHandlerName: form.name.trim(),
            offSiteHandlerPhone: form.phone.trim(),
            offSiteMakerId: maker?._id || undefined,
            expectedReturnAt: form.due || undefined
          })
        });
        sent.push(res.row);
      }
      setSending(null);
      setMessageFor(combinedRow(sent));
      await load();
    } catch (e) {
      setErr(describeApiError(e, "Could not mark as sent"));
    } finally {
      setBusy(null);
    }
  }

  async function share(r: Row) {
    try {
      await navigator.share({ text: said(r.message) });
    } catch {
      /* closed the share menu */
    }
  }

  async function copy(r: Row) {
    try {
      await navigator.clipboard.writeText(said(r.message));
      push("Message copied", "ok");
    } catch {
      push("Could not copy — select the text and copy it", "err");
    }
  }

  async function markBack(rows: Row[]) {
    const r = rows[0];
    setBusy(r.itemId);
    try {
      let res = { completed: false, code: r.code };
      for (const one of rows) {
        res = await apiJson<{ completed: boolean; code: string }>(`/api/off-site/items/${one.itemId}/back`, {
          method: "POST",
          body: "{}"
        });
      }
      push(rows.length > 1 ? `${rows.length} pieces are back` : `${res.code} is back`, "ok");
      if (r.outsourced && rows.length === 1) {
        // It never had a label: print it now, to stick on.
        setReturned({
          key: `back-${r.itemId}`,
          kind: "garment",
          code: res.code,
          title: r.clothingType,
          subtitle: r.customer.name || "—",
          due: r.due,
          priority: r.priority,
          orderId: r.orderId
        });
      }
      await load();
    } catch (e) {
      setErr(describeApiError(e, "Could not mark as back"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageSizeStyle mode={mode} />
      {returned && <PrintSheet labels={[returned]} mode={mode} />}

      <div className="label-screen space-y-6">
        <PageHeader
          title="Off-site"
          hint="Everything that goes to outside people: trousers, off-site cutting, netela fringe twisting. A trouser gets its label when it comes back."
        />
        {err && <ErrorState message={err} />}

        <input
          className="ui-input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find: code, customer, maker, or a size like 82"
          aria-label="Find off-site garment"
        />

        {!data ? (
          <Skeleton className="h-40" />
        ) : (
          <>
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-ink">
                To send <span className="text-ink-muted">({toSend.length} {toSend.length === 1 ? "piece" : "pieces"})</span>
              </h2>
              {toSend.length === 0 ? (
                <p className="text-sm text-ink-muted">Nothing waiting to be sent.</p>
              ) : (
                <ul className="space-y-2">
                  {toSendStacks.map((rows) => {
                    const r = rows[0];
                    return (
                    <li
                      key={r.itemId}
                      id={`send-${r.itemId}`}
                      className={clsx("ui-card space-y-3 p-4", sending?.[0].itemId === r.itemId && "ring-2 ring-accent")}
                    >
                      <RowHead rows={rows} />
                      {sending?.[0].itemId === r.itemId ? (
                        <div className="grid gap-2 rounded-control bg-canvas p-3 sm:grid-cols-3">
                          <label className="text-xs text-ink-muted sm:col-span-1">
                            Maker
                            <input
                              className="ui-input mt-1"
                              list="known-makers"
                              value={form.name}
                              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                              placeholder="Name"
                              autoFocus
                            />
                            {form.name.trim() &&
                              (matchedMaker ? (
                                <span className="mt-1 block text-accent">Registered maker · goes in their pay log</span>
                              ) : (
                                <span className="mt-1 flex min-h-11 items-center gap-2">
                                  <input type="checkbox" checked={saveMaker} onChange={(e) => setSaveMaker(e.target.checked)} />
                                  Save {form.name.trim()} as a maker, so they are in the pay log
                                </span>
                              ))}
                          </label>
                          <label className="text-xs text-ink-muted">
                            Phone (optional)
                            <input
                              className="ui-input mt-1"
                              inputMode="tel"
                              value={form.phone}
                              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                            />
                          </label>
                          <label className="text-xs text-ink-muted">
                            Due back
                            <input
                              type="date"
                              className="ui-input mt-1"
                              value={form.due}
                              onChange={(e) => setForm((f) => ({ ...f, due: e.target.value }))}
                            />
                          </label>
                          <div className="flex gap-2 sm:col-span-3">
                            <Button type="button" disabled={busy === r.itemId} onClick={confirmSend}>
                              {busy === r.itemId ? "Saving…" : rows.length > 1 ? `Mark ${rows.length} as sent & get message` : "Mark as sent & get message"}
                            </Button>
                            <Button type="button" variant="ghost" onClick={() => setSending(null)}>
                              Cancel
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <Button type="button" onClick={() => startSend(rows)}>
                          {rows.length > 1 ? `Send all ${rows.length} to maker` : "Send to maker"}
                        </Button>
                      )}
                    </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-ink">
                Away <span className="text-ink-muted">({(data.away || []).length})</span>
              </h2>
              {awayGroups.length === 0 ? (
                <EmptyState title="Nothing is away" body="Garments sent to outside makers show here until they come back." />
              ) : (
                awayGroups.map(([who, rows]) => (
                  <div key={who} className="ui-card space-y-2 p-4">
                    <p className="text-sm font-semibold text-ink">
                      {who} <span className="font-normal text-ink-muted">· {rows.reduce((n, g) => n + g.length, 0)} away</span>
                    </p>
                    <ul className="divide-y divide-line">
                      {rows.map((g) => (
                        <li key={g[0].itemId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                          <RowHead rows={g} />
                          <div className="flex gap-2">
                            <Button type="button" variant="ghost" size="sm" onClick={() => setMessageFor(combinedRow(g))}>
                              Message
                            </Button>
                            <Button type="button" size="sm" disabled={busy === g[0].itemId} onClick={() => void markBack(g)}>
                              {busy === g[0].itemId ? "…" : g.length > 1 ? `All ${g.length} came back` : "It came back"}
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </section>
          </>
        )}
      </div>

      <datalist id="known-makers">
        {[...new Set([...makers.map((m) => m.name), ...knownMakers])].map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      {messageFor && (
        <Dialog title={`Message for ${messageFor.trip?.handlerName || "the maker"}`} onClose={() => setMessageFor(null)}>
          <pre className="whitespace-pre-wrap rounded-control bg-canvas p-3 font-mono text-sm text-ink">
            {said(messageFor.message)}
          </pre>
          {messageFor.pictures && messageFor.pictures.length > 0 && (
            <div>
              <p className="ui-label">Design pictures (linked in the message)</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {messageFor.pictures.map((p) => (
                  <a key={p.url} href={p.url} target="_blank" rel="noreferrer" title={p.caption || p.category}>
                    <img src={p.url} alt={p.caption || p.category} className="h-20 w-20 rounded-control border border-line object-cover" />
                  </a>
                ))}
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {canShare && (
              <Button type="button" onClick={() => void share(messageFor)}>
                Share…
              </Button>
            )}
            <Button type="button" variant={canShare ? "secondary" : "primary"} onClick={() => void copy(messageFor)}>
              Copy message
            </Button>
            <a
              href={telegramLink(said(messageFor.message))}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-10 items-center rounded-control border border-line px-3 text-sm font-medium text-ink hover:bg-canvas"
            >
              Open in Telegram
            </a>
          </div>
          <p className="text-xs text-ink-muted">
            {messageFor.outsourced
              ? "No label yet: ask the maker to write the code on a piece of tape inside the garment."
              : "It goes out with its label on — nothing to write."}
          </p>
        </Dialog>
      )}

      {returned && (
        <Dialog title={`${returned.code} is back — print its label`} onClose={() => setReturned(null)}>
          <div className="flex justify-center">
            <LabelCard label={returned} mode={mode} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" onClick={() => window.print()}>
              Print label
            </Button>
            <PrintModeToggle mode={mode} onChange={setMode} />
          </div>
          <p className="text-xs text-ink-muted">Stick it on the garment. It is now in the showroom.</p>
        </Dialog>
      )}
    </div>
  );
}

function RowHead({ rows }: { rows: Row[] }) {
  const r = rows[0];
  const trip = r.trip;
  const many = rows.length > 1;
  return (
    <div className="min-w-0">
      <p className="font-mono text-sm font-semibold text-ink" title={rows.map((x) => x.code).join(", ")}>
        {many ? `${rows[0].code} … ${rows[rows.length - 1].code}` : r.code}{" "}
        {r.priority !== "NORMAL" && <Badge tone={r.priority === "VIP" ? "accent" : "warn"}>{r.priority}</Badge>}
      </p>
      <p className="text-sm text-ink">
        {many ? `${rows.length} × ` : ""}
        {typeName(r.clothingType)} · {r.customer.name || "—"} ·{" "}
        <Link className="text-accent" to={`/orders/${encodeURIComponent(r.orderId)}`}>
          {shortOrderId(r.orderId)}
        </Link>
      </p>
      {!r.trip && (r.offSiteFor?.length || 0) > 0 && (
        <p className="text-xs text-ink-muted">
          {r.outsourced && r.offSiteFor!.includes("SEWING_CUTTING")
            ? "Made by the maker"
            : `For: ${r.offSiteFor!.map((st) => stageLabel(st)).join(", ")}`}
        </p>
      )}
      {sizes(r.measurements) && <p className="text-xs text-ink-muted">{sizes(r.measurements)}</p>}
      <p className={clsx("text-xs", trip?.overdue ? "font-semibold text-red-700" : "text-ink-muted")}>
        {trip
          ? `Due back ${trip.expectedReturnAt ? formatDate(trip.expectedReturnAt) : "—"}${trip.overdue ? " · late" : ""}`
          : `Order due ${formatDate(r.due)}`}
      </p>
    </div>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="label-screen overlay-in fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-lg space-y-3 rounded-lg bg-surface p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          <button type="button" onClick={onClose} className="min-h-9 rounded-control px-2 text-ink-muted hover:text-ink" aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
