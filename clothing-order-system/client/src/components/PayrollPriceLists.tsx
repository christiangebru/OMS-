import { DateField } from "@/components/ui/DateField";
import { useCallback, useEffect, useMemo, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { apiJson, describeApiError } from "@/lib/api";
import { formatDate, stageLabel, typeName } from "@/lib/format";
import { ErrorState, Skeleton } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";

/**
 * Prices: what the shop pays for each piece. One screen, one Save button.
 * - Type a price, Enter moves down, paste a block from Excel.
 * - Prices that already paid someone stay put; blanks can still be filled in, and a
 *   changed price starts on a date (earlier orders keep the prices they were taken at).
 * - Pieces that were waiting for a price are paid by themselves when it is saved.
 */

type Rate = {
  kind: "embroidery" | "design" | "sewing" | "offsite";
  clothingType?: string;
  sizeGroup?: string;
  embroideryType?: string;
  widthBand?: string;
  payLevel?: string;
  work?: string;
  minPrice: number;
  maxPrice: number;
};

type PriceList = { _id: string; startsOn: string; note: string; used: boolean; rates: Rate[] };

type Options = {
  embroideryTypes: Array<{ key: string; label: string }>;
  widthBands: string[];
  payLevels: string[];
  sizeGroups: string[];
  clothingTypes: Array<{ key: string; label: string; active: boolean; hasDesign: boolean; hasEmbroidery: boolean; hasSewing: boolean }>;
  offSiteWork: Array<{ clothingType: string; work: string }>;
};

type Cell = { min: string; max: string };
type Cells = Record<string, Cell>;
type Caught = { fixed: number; added: number };

/** First list: it starts "from the beginning" so every existing order is covered. */
const FIRST_LIST_DATE = "2020-01-01";

function rk(r: Partial<Rate>) {
  return [r.kind, r.clothingType || "", r.sizeGroup || "", r.embroideryType || "", r.widthBand || "", r.payLevel || "", r.work || ""].join("|");
}

function toCells(rates: Rate[]): Cells {
  const out: Cells = {};
  for (const r of rates) out[rk(r)] = { min: String(r.minPrice || ""), max: String(r.maxPrice || "") };
  return out;
}

const lohi = (c?: Cell) => {
  const a = Number(c?.min) || 0;
  const b = Number(c?.max) || 0;
  return { lo: a || b, hi: b || a };
};
const filled = (c?: Cell) => lohi(c).lo > 0;

function fromCells(cells: Cells): Rate[] {
  const out: Rate[] = [];
  for (const [key, c] of Object.entries(cells)) {
    const { lo, hi } = lohi(c);
    if (!lo) continue;
    const [kind, clothingType, sizeGroup, embroideryType, widthBand, payLevel, work] = key.split("|");
    out.push({
      kind: kind as Rate["kind"],
      clothingType,
      sizeGroup,
      embroideryType,
      widthBand,
      payLevel,
      work,
      minPrice: lo,
      maxPrice: kind === "embroidery" ? Math.max(lo, hi) : lo
    });
  }
  return out;
}

const BAND_LABELS: Record<string, string> = { "0-29": "Under 30 cm", "70+": "70 cm and more" };
const bandLabel = (b: string) => BAND_LABELS[b] || `${b} cm`;
const workLabel = (w: string) => w.split("+").map((s) => stageLabel(s)).join(" + ");
const money = (n: number) => `${Math.round(n).toLocaleString("en-US")} ETB`;
const todayStr = () => new Date().toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);

type GridProps = {
  cells: Cells;
  setCells: (fn: (c: Cells) => Cells) => void;
  baseline: Cells;
  readOnly: boolean;
};

/** One price box: 44 px tall, Enter/↓ goes down, ↑ up, and a block pasted from Excel fills the grid. */
function Box({
  grid, r, c, cellKey, field, p, placeholder, label
}: { grid: string; r: number; c: number; cellKey: string; field: "min" | "max"; p: GridProps; placeholder?: string; label: string }) {
  const cell = p.cells[cellKey];
  const value = cell?.[field] ?? "";
  const was = p.baseline[cellKey]?.[field] ?? "";
  const changed = value !== was && !(value === "" && was === "");
  const set = (key: string, f: "min" | "max", v: string) =>
    p.setCells((all) => {
      const cur = all[key] || { min: "", max: "" };
      const next = { ...cur, [f]: v };
      // A single-price cell keeps both numbers equal.
      if (!key.startsWith("embroidery|")) next.max = v;
      return { ...all, [key]: next };
    });
  function go(e: KeyboardEvent<HTMLInputElement>, dr: number) {
    e.preventDefault();
    const next = document.querySelector<HTMLInputElement>(`input[data-g="${grid}"][data-r="${r + dr}"][data-c="${c}"]`);
    next?.focus();
  }
  function paste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text");
    if (!/[\t\n]/.test(text.trim())) return; // one value: normal paste
    e.preventDefault();
    text.trim().split(/\r?\n/).forEach((line, dr) =>
      line.split("\t").forEach((raw, dc) => {
        const v = raw.replace(/[^\d.]/g, "");
        const el = document.querySelector<HTMLInputElement>(`input[data-g="${grid}"][data-r="${r + dr}"][data-c="${c + dc}"]`);
        if (el?.dataset.key && el.dataset.field) set(el.dataset.key, el.dataset.field as "min" | "max", v);
      })
    );
  }
  return (
    <input
      aria-label={label}
      data-g={grid}
      data-r={r}
      data-c={c}
      data-key={cellKey}
      data-field={field}
      className={clsx(
        "min-h-11 w-24 rounded-control border px-2 text-right text-sm tabular focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:bg-canvas",
        changed ? "border-accent bg-accent-soft" : "border-line bg-surface"
      )}
      type="text"
      inputMode="decimal"
      placeholder={placeholder}
      value={value}
      disabled={p.readOnly}
      onFocus={(e) => e.target.select()}
      onChange={(e) => set(cellKey, field, e.target.value.replace(/[^\d.]/g, ""))}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === "ArrowDown") go(e, e.shiftKey ? -1 : 1);
        else if (e.key === "ArrowUp") go(e, -1);
      }}
      onPaste={paste}
    />
  );
}

function Section({ title, hint, set, total, children }: { title: string; hint: string; set: number; total: number; children: ReactNode }) {
  return (
    <section className="ui-card space-y-3 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        <span className={clsx("text-xs", set === total ? "text-accent" : "text-ink-muted")}>
          {set} of {total} prices set
        </span>
      </div>
      <p className="max-sm:hidden text-sm text-ink-muted">{hint}</p>
      {children}
    </section>
  );
}

function Grid({
  id, p, rows, cols, rate
}: { id: string; p: GridProps; rows: Array<{ key: string; label: string }>; cols: Array<{ key: string; label: string }>; rate: (row: string, col: string) => Partial<Rate> }) {
  if (!rows.length) return <p className="text-sm text-ink-muted">No garment types use this.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left">
            <th className="sticky left-0 bg-surface py-2 pr-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">Garment</th>
            {cols.map((c) => (
              <th key={c.key} className="px-1 py-2 text-right text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={row.key} className="border-t border-line">
              <td className="sticky left-0 max-w-[11rem] bg-surface py-1.5 pr-3 font-medium text-ink">{row.label}</td>
              {cols.map((col, ci) => {
                const key = rk(rate(row.key, col.key));
                return (
                  <td key={col.key} className="px-1 py-1.5 text-right">
                    <Box grid={id} r={ri} c={ci} cellKey={key} field="min" p={p} label={`${row.label}, ${col.label}`} />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PriceListsPanel() {
  const [opts, setOpts] = useState<Options | null>(null);
  const [lists, setLists] = useState<PriceList[] | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [viewId, setViewId] = useState<string | null>(null);
  const [cells, setCells] = useState<Cells>({});
  const [baseline, setBaseline] = useState<Cells>({});
  const [embType, setEmbType] = useState("");
  const [raise, setRaise] = useState("");
  const [from, setFrom] = useState(todayStr());
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [o, l] = await Promise.all([
        apiJson<Options>("/api/payroll/options"),
        apiJson<{ lists: PriceList[]; currentId: string | null }>("/api/payroll/price-lists")
      ]);
      setOpts(o);
      setLists(l.lists);
      const cur = l.lists.find((x) => x._id === l.currentId) || l.lists[0] || null;
      setCurrentId(cur?._id || null);
      setViewId(null);
      const c = toCells(cur?.rates || []);
      setCells(c);
      setBaseline(c);
      setEmbType((t) => t || o.embroideryTypes[0]?.key || "");
      setFrom(cur && cur.startsOn >= todayStr() ? addDays(cur.startsOn, 1) : todayStr());
    } catch (e) {
      setErr(describeApiError(e, "Could not load prices"));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const current = lists?.find((l) => l._id === currentId) || null;
  const viewing = viewId && viewId !== currentId ? lists?.find((l) => l._id === viewId) || null : null;
  const shown: Cells = viewing ? toCells(viewing.rates) : cells;

  const changes = useMemo(() => {
    const fills: string[] = [];
    const edits: string[] = [];
    for (const key of new Set([...Object.keys(baseline), ...Object.keys(cells)])) {
      const b = lohi(baseline[key]);
      const c = lohi(cells[key]);
      if (b.lo === c.lo && b.hi === c.hi) continue;
      (b.lo ? edits : fills).push(key);
    }
    return { fills, edits };
  }, [baseline, cells]);
  const dirty = changes.fills.length + changes.edits.length;
  const locked = Boolean(current?.used);
  const needsDate = locked && changes.edits.length > 0;

  const types = useMemo(() => (opts?.clothingTypes || []).filter((t) => t.active), [opts]);
  const gridProps: GridProps = { cells: shown, setCells, baseline: viewing ? shown : baseline, readOnly: Boolean(viewing) };

  function raiseAll() {
    const pct = Number(raise);
    if (!pct) return;
    setCells((all) => {
      const next: Cells = {};
      for (const [k, c] of Object.entries(all)) {
        const { lo, hi } = lohi(c);
        next[k] = lo ? { min: String(Math.round(lo * (1 + pct / 100))), max: String(Math.round(hi * (1 + pct / 100))) } : c;
      }
      return next;
    });
    setRaise("");
  }

  async function save() {
    setBusy(true);
    setErr(null);
    setMsg(null);
    const caught: Caught = { fixed: 0, added: 0 };
    const add = (r: { caughtUp?: { fixed: number; added: number } }) => {
      caught.fixed += r.caughtUp?.fixed || 0;
      caught.added += r.caughtUp?.added || 0;
    };
    try {
      let note = "Prices saved.";
      if (!current) {
        add(await apiJson("/api/payroll/price-lists", { method: "POST", body: JSON.stringify({ startsOn: FIRST_LIST_DATE, rates: fromCells(cells) }) }));
      } else if (!locked) {
        add(await apiJson(`/api/payroll/price-lists/${current._id}`, { method: "PUT", body: JSON.stringify({ rates: fromCells(cells) }) }));
      } else {
        if (changes.fills.length) {
          const merged: Cells = { ...baseline };
          for (const k of changes.fills) merged[k] = cells[k];
          add(await apiJson(`/api/payroll/price-lists/${current._id}`, { method: "PUT", body: JSON.stringify({ rates: fromCells(merged) }) }));
        }
        if (changes.edits.length) {
          add(await apiJson("/api/payroll/price-lists", { method: "POST", body: JSON.stringify({ startsOn: from, rates: fromCells(cells) }) }));
          note = `Prices saved. Changed prices apply to orders taken from ${formatDate(from)}; earlier orders keep their prices.`;
        }
      }
      await load();
      setMsg(caught.fixed ? `${note} ${caught.fixed} waiting ${caught.fixed === 1 ? "piece was" : "pieces were"} paid at last: +${money(caught.added)}.` : note);
    } catch (e) {
      setErr(describeApiError(e, "Could not save the prices"));
    } finally {
      setBusy(false);
    }
  }

  if (err && !opts) return <ErrorState message={err} />;
  if (!opts || !lists) return <Skeleton className="h-60" />;

  const embBands = opts.widthBands;
  const embCount = (t: string) => embBands.filter((b) => filled(shown[rk({ kind: "embroidery", embroideryType: t, widthBand: b })])).length;
  const designRows = types.filter((t) => t.hasDesign).map((t) => ({ key: t.key, label: typeName(t.label) }));
  const sizeCols = opts.sizeGroups.map((s) => ({ key: s, label: s === "adult" ? "Adult" : "Kids" }));
  const sewingRows = types.filter((t) => t.hasSewing).map((t) => ({ key: t.key, label: typeName(t.label) }));
  const sewingCols = opts.sizeGroups.flatMap((s) => opts.payLevels.map((lv) => ({ key: `${s}:${lv}`, label: `${s === "adult" ? "Adult" : "Kids"} ${lv}` })));
  const offRows = opts.offSiteWork
    .filter((w) => types.some((t) => t.key === w.clothingType))
    .map((w) => ({ key: `${w.clothingType}#${w.work}`, label: `${typeName(types.find((t) => t.key === w.clothingType)?.label || w.clothingType)} · ${workLabel(w.work)}` }));
  const count = (kind: string, n: number) => ({ set: Object.entries(shown).filter(([k, c]) => k.startsWith(`${kind}|`) && filled(c)).length, total: n });
  const emb = count("embroidery", opts.embroideryTypes.length * embBands.length);
  const des = count("design", designRows.length * sizeCols.length);
  const sew = count("sewing", sewingRows.length * sewingCols.length);
  const off = count("offsite", offRows.length * sizeCols.length);
  const allSet = emb.set + des.set + sew.set + off.set;

  return (
    <div className="space-y-4 pb-28">
      <div className="ui-card space-y-2 p-4">
        <p className="text-sm text-ink">
          Type what you pay for each piece. <b>Enter</b> moves down, and you can paste a block copied from Excel. Leave blank what you don't use.
        </p>
        <p className="text-xs text-ink-muted">
          {current ? `Prices in force since ${current.startsOn === FIRST_LIST_DATE ? "the start" : formatDate(current.startsOn)} · ` : "No prices yet · "}
          {allSet} set. A piece scanned out before its price is set is paid by itself as soon as you save the price.
        </p>
        <div className="flex flex-wrap items-end gap-2 pt-1">
          <label className="block">
            <span className="ui-label">Raise every price by</span>
            <span className="mt-1 flex items-center gap-1">
              <input
                className="min-h-11 w-20 rounded-control border border-line bg-surface px-2 text-right text-sm tabular"
                inputMode="decimal"
                value={raise}
                onChange={(e) => setRaise(e.target.value.replace(/[^\d.-]/g, ""))}
                aria-label="Percent to raise every price by"
                disabled={Boolean(viewing)}
              />
              <span className="text-sm text-ink-muted">%</span>
            </span>
          </label>
          <Button type="button" variant="secondary" disabled={!Number(raise) || Boolean(viewing)} onClick={raiseAll}>
            Apply
          </Button>
          {lists.length > 1 && (
            <details className="ml-auto">
              <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-accent">Earlier prices</summary>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {lists.map((l) => (
                  <button
                    key={l._id}
                    type="button"
                    onClick={() => setViewId(l._id === currentId ? null : l._id)}
                    className={clsx("min-h-11 rounded-control px-3 text-sm font-medium", (viewId || currentId) === l._id ? "bg-accent text-white" : "bg-canvas text-ink-muted hover:text-ink")}
                  >
                    {l.startsOn === FIRST_LIST_DATE ? "From the start" : `From ${formatDate(l.startsOn)}`}
                  </button>
                ))}
              </div>
            </details>
          )}
        </div>
      </div>

      {viewing && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-control bg-amber-50 p-3 text-sm text-amber-900">
          <span>You are looking at older prices. They can't be changed.</span>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setCells(toCells(viewing.rates));
              setViewId(null);
            }}
          >
            Start from these prices
          </Button>
        </div>
      )}

      <Section
        title="Embroidery"
        hint="Labour and thread together, for one garment, including any netela or belt ordered with it. Light density pays the lower price, heavy the higher, normal the middle."
        set={emb.set}
        total={emb.total}
      >
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Embroidery type">
          {opts.embroideryTypes.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={embType === t.key}
              onClick={() => setEmbType(t.key)}
              className={clsx("min-h-11 rounded-control px-3 text-sm font-medium", embType === t.key ? "bg-accent text-white" : "bg-canvas text-ink-muted hover:text-ink")}
            >
              {t.label} <span className="opacity-70">{embCount(t.key)}/{embBands.length}</span>
            </button>
          ))}
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-right text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              <th className="py-2 pr-3 text-left">Width</th>
              <th className="px-1 py-2">Light</th>
              <th className="px-1 py-2">Heavy</th>
              <th className="px-1 py-2 pl-3">Normal</th>
            </tr>
          </thead>
          <tbody>
            {embBands.map((b, ri) => {
              const key = rk({ kind: "embroidery", embroideryType: embType, widthBand: b });
              const { lo, hi } = lohi(shown[key]);
              return (
                <tr key={b} className="border-t border-line">
                  <td className="py-1.5 pr-3 font-medium text-ink">{bandLabel(b)}</td>
                  <td className="px-1 py-1.5 text-right">
                    <Box grid="emb" r={ri} c={0} cellKey={key} field="min" p={gridProps} label={`${bandLabel(b)}, light`} />
                  </td>
                  <td className="px-1 py-1.5 text-right">
                    <Box grid="emb" r={ri} c={1} cellKey={key} field="max" p={gridProps} placeholder={lo ? String(lo) : ""} label={`${bandLabel(b)}, heavy`} />
                  </td>
                  <td className="px-1 py-1.5 pl-3 text-right tabular text-ink-muted">{lo ? Math.round((lo + hi) / 2).toLocaleString("en-US") : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>

      <Section title="Design fee" hint="Paid to the designer and taken from the embroiderer of the same garment." set={des.set} total={des.total}>
        <Grid id="design" p={gridProps} rows={designRows} cols={sizeCols} rate={(row, col) => ({ kind: "design", clothingType: row, sizeGroup: col })} />
      </Section>

      <Section
        title="Sewing"
        hint="One price per piece for sewing & cutting and final sewing together, by the worker's level (A, B or C). Paid when the sewing is finished. A belt ordered with a garment is included in the garment's price."
        set={sew.set}
        total={sew.total}
      >
        <Grid
          id="sewing"
          p={gridProps}
          rows={sewingRows}
          cols={sewingCols}
          rate={(row, col) => {
            const [size, level] = col.split(":");
            return { kind: "sewing", clothingType: row, sizeGroup: size, payLevel: level };
          }}
        />
      </Section>

      <Section title="Outside makers" hint="Paid to a registered maker each time a garment comes back from them." set={off.set} total={off.total}>
        <Grid
          id="offsite"
          p={gridProps}
          rows={offRows}
          cols={sizeCols}
          rate={(row, col) => {
            const [clothingType, work] = row.split("#");
            return { kind: "offsite", clothingType, work, sizeGroup: col };
          }}
        />
      </Section>

      <div className="fixed inset-x-0 bottom-16 z-20 border-t border-line glass-bar px-4 py-3 lg:bottom-0 lg:left-[232px]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1 text-sm">
            {err ? (
              <span className="text-red-700">{err}</span>
            ) : msg && !dirty ? (
              <span className="text-accent">{msg}</span>
            ) : dirty ? (
              <span className="text-ink">
                {dirty} {dirty === 1 ? "price" : "prices"} changed
                {needsDate && (
                  <span className="text-ink-muted">
                    {" "}
                    · changed prices apply to orders taken from{" "}
                    <DateField
                      aria-label="Changed prices start on"
                      className="ml-1 min-h-11 rounded-control border border-line bg-surface px-2 text-sm"
                      value={from}
                      min={addDays(current?.startsOn || todayStr(), 1)}
                      onChange={(e) => setFrom(e.target.value)}
                    />
                  </span>
                )}
              </span>
            ) : (
              <span className="text-ink-muted">Nothing changed.</span>
            )}
          </div>
          <Button type="button" disabled={!dirty || busy || Boolean(viewing) || (needsDate && !from)} onClick={() => void save()}>
            {busy ? "Saving…" : "Save prices"}
          </Button>
        </div>
      </div>
    </div>
  );
}
