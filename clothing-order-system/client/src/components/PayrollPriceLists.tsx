import { useCallback, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { apiJson, describeApiError } from "@/lib/api";
import { stageLabel, typeName } from "@/lib/format";
import { Badge, ErrorState, Skeleton } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";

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

function rk(r: Partial<Rate>) {
  return [r.kind, r.clothingType || "", r.sizeGroup || "", r.embroideryType || "", r.widthBand || "", r.payLevel || "", r.work || ""].join("|");
}

function toCells(rates: Rate[]) {
  const out: Record<string, Cell> = {};
  for (const r of rates) out[rk(r)] = { min: String(r.minPrice || ""), max: String(r.maxPrice || "") };
  return out;
}

function fromCells(cells: Record<string, Cell>): Rate[] {
  const out: Rate[] = [];
  for (const [key, c] of Object.entries(cells)) {
    const min = Number(c.min) || 0;
    const max = Number(c.max) || 0;
    if (!min && !max) continue;
    const [kind, clothingType, sizeGroup, embroideryType, widthBand, payLevel, work] = key.split("|");
    out.push({
      kind: kind as Rate["kind"],
      clothingType,
      sizeGroup,
      embroideryType,
      widthBand,
      payLevel,
      work,
      minPrice: min,
      maxPrice: kind === "embroidery" ? Math.max(min, max) : min
    });
  }
  return out;
}

const BAND_LABELS: Record<string, string> = { "0-29": "Under 30 cm", "70+": "70 cm +" };
const bandLabel = (b: string) => BAND_LABELS[b] || `${b} cm`;
const workLabel = (w: string) => w.split("+").map((s) => stageLabel(s)).join(" + ");

/** Price lists: the rates in force from a start date. A list that has paid someone is locked. */
export function PriceListsPanel() {
  const [opts, setOpts] = useState<Options | null>(null);
  const [lists, setLists] = useState<PriceList[] | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [cells, setCells] = useState<Record<string, Cell>>({});
  const [newDate, setNewDate] = useState(new Date().toISOString().slice(0, 10));
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (pick?: string) => {
    try {
      const [o, l] = await Promise.all([
        apiJson<Options>("/api/payroll/options"),
        apiJson<{ lists: PriceList[]; currentId: string | null }>("/api/payroll/price-lists")
      ]);
      setOpts(o);
      setLists(l.lists);
      setCurrentId(l.currentId);
      const id = pick || l.currentId || l.lists[0]?._id || null;
      setSelected(id);
      setCells(toCells(l.lists.find((x) => x._id === id)?.rates || []));
    } catch (e) {
      setErr(describeApiError(e, "Could not load price lists"));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const list = lists?.find((l) => l._id === selected) || null;
  const locked = Boolean(list?.used);

  function pick(id: string) {
    setSelected(id);
    setCells(toCells(lists?.find((x) => x._id === id)?.rates || []));
    setMsg(null);
  }

  async function saveAsNew() {
    setBusy(true);
    setErr(null);
    try {
      const created = await apiJson<PriceList>("/api/payroll/price-lists", {
        method: "POST",
        body: JSON.stringify({ startsOn: newDate, rates: fromCells(cells) })
      });
      setMsg(`New price list saved: it applies to orders taken from ${created.startsOn}.`);
      await load(created._id);
    } catch (e) {
      setErr(describeApiError(e, "Could not save the price list"));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!list) return;
    setBusy(true);
    setErr(null);
    try {
      await apiJson(`/api/payroll/price-lists/${list._id}`, { method: "PUT", body: JSON.stringify({ rates: fromCells(cells) }) });
      setMsg("Prices saved.");
      await load(list._id);
    } catch (e) {
      setErr(describeApiError(e, "Could not save the prices"));
    } finally {
      setBusy(false);
    }
  }

  const types = useMemo(() => (opts?.clothingTypes || []).filter((t) => t.active), [opts]);

  if (err && !opts) return <ErrorState message={err} />;
  if (!opts || !lists) return <Skeleton className="h-60" />;

  const cell = (r: Partial<Rate>, range = false) => {
    const key = rk(r);
    const c = cells[key] || { min: "", max: "" };
    const set = (patch: Partial<Cell>) => setCells((all) => ({ ...all, [key]: { ...c, ...patch } }));
    const input = (v: string, onChange: (v: string) => void, label: string) => (
      <input
        aria-label={label}
        className="w-20 rounded-control border border-line bg-surface px-2 py-1.5 text-right text-sm tabular disabled:bg-canvas"
        type="number"
        min={0}
        inputMode="decimal"
        value={v}
        disabled={locked}
        onChange={(e) => onChange(e.target.value)}
      />
    );
    return (
      <td className="whitespace-nowrap !px-2">
        {range ? (
          <span className="inline-flex items-center gap-1">
            {input(c.min, (v) => set({ min: v }), "lowest")}
            <span className="text-ink-faint">–</span>
            {input(c.max, (v) => set({ max: v }), "highest")}
          </span>
        ) : (
          input(c.min, (v) => set({ min: v, max: v }), "price")
        )}
      </td>
    );
  };

  return (
    <div className="space-y-6">
      <div className="ui-card flex flex-wrap items-center gap-2 p-4">
        {lists.length === 0 && <p className="text-sm text-ink-muted">No price list yet. Fill in the prices below and save them with a start date.</p>}
        {lists.map((l) => (
          <button
            key={l._id}
            type="button"
            onClick={() => pick(l._id)}
            className={clsx(
              "min-h-11 rounded-control px-3 py-1.5 text-sm font-medium",
              selected === l._id ? "bg-accent text-white" : "bg-canvas text-ink-muted hover:text-ink"
            )}
          >
            From {l.startsOn}
            {l._id === currentId ? " · in force" : ""}
          </button>
        ))}
      </div>

      {locked && (
        <p className="rounded-control bg-amber-50 p-3 text-sm text-amber-900">
          Workers have been paid from this list, so it can't be changed. To change prices, copy it below as a new list with
          the date the new prices start; orders taken before that date keep these prices.
        </p>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-ink">Embroidery (labour + thread)</h2>
        <p className="text-xs text-ink-muted">Lowest – highest. Light density pays the lowest, normal the middle, heavy the highest.</p>
        <div className="overflow-x-auto border border-line bg-surface">
          <table className="ui-table text-sm">
            <thead className="border-b border-line">
              <tr>
                <th>Type</th>
                {opts.widthBands.map((b) => (
                  <th key={b}>{bandLabel(b)}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {opts.embroideryTypes.map((t) => (
                <tr key={t.key}>
                  <td className="whitespace-nowrap font-medium">{t.label}</td>
                  {opts.widthBands.map((b) => (
                    <RenderCell key={b}>{cell({ kind: "embroidery", embroideryType: t.key, widthBand: b }, true)}</RenderCell>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-ink">Design fee</h2>
        <p className="text-xs text-ink-muted">Paid to the designer and taken from the embroiderer of the same garment.</p>
        <RateTable
          rows={types.filter((t) => t.hasDesign).map((t) => ({ key: t.key, label: typeName(t.label) }))}
          cols={opts.sizeGroups.map((s) => ({ key: s, label: s === "adult" ? "Adult" : "Kids" }))}
          render={(row, col) => cell({ kind: "design", clothingType: row, sizeGroup: col })}
        />
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-ink">Sewing (per piece, by the worker's level)</h2>
        <p className="text-xs text-ink-muted">One price for sewing & cutting and final sewing, paid when the sewing is finished.</p>
        <RateTable
          rows={types.filter((t) => t.hasSewing).map((t) => ({ key: t.key, label: typeName(t.label) }))}
          cols={opts.sizeGroups.flatMap((s) =>
            opts.payLevels.map((lv) => ({ key: `${s}:${lv}`, label: `${s === "adult" ? "Adult" : "Kids"} ${lv}` }))
          )}
          render={(row, col) => {
            const [size, level] = col.split(":");
            return cell({ kind: "sewing", clothingType: row, sizeGroup: size, payLevel: level });
          }}
        />
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-ink">Off-site makers (per trip)</h2>
        <p className="text-xs text-ink-muted">Paid to a registered maker when the garment comes back.</p>
        <RateTable
          rows={opts.offSiteWork
            .filter((w) => types.some((t) => t.key === w.clothingType))
            .map((w) => ({
              key: `${w.clothingType}#${w.work}`,
              label: `${typeName(types.find((t) => t.key === w.clothingType)?.label || w.clothingType)} · ${workLabel(w.work)}`
            }))}
          cols={opts.sizeGroups.map((s) => ({ key: s, label: s === "adult" ? "Adult" : "Kids" }))}
          render={(row, col) => {
            const [clothingType, work] = row.split("#");
            return cell({ kind: "offsite", clothingType, work, sizeGroup: col });
          }}
        />
      </section>

      <div className="ui-card sticky bottom-2 flex flex-wrap items-end gap-3 p-4 shadow-lift">
        {list && !locked && (
          <Button type="button" disabled={busy} onClick={() => void save()}>
            {busy ? "Saving…" : `Save list from ${list.startsOn}`}
          </Button>
        )}
        <label>
          <span className="ui-label">New prices start on</span>
          <input className="ui-input" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
        </label>
        <Button type="button" variant={list && !locked ? "secondary" : "primary"} disabled={busy || !newDate} onClick={() => void saveAsNew()}>
          Save as a new price list
        </Button>
        {list?.used && <Badge tone="neutral">locked</Badge>}
        {msg && <p className="w-full text-sm text-accent">{msg}</p>}
        {err && <p className="w-full text-sm text-red-700">{err}</p>}
      </div>
    </div>
  );
}

function RateTable({
  rows,
  cols,
  render
}: {
  rows: Array<{ key: string; label: string }>;
  cols: Array<{ key: string; label: string }>;
  render: (row: string, col: string) => React.ReactNode;
}) {
  if (!rows.length) return <p className="text-sm text-ink-muted">No garment types use this.</p>;
  return (
    <div className="overflow-x-auto border border-line bg-surface">
      <table className="ui-table text-sm">
        <thead className="border-b border-line">
          <tr>
            <th>Garment</th>
            {cols.map((c) => (
              <th key={c.key}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="whitespace-nowrap font-medium">{r.label}</td>
              {cols.map((c) => (
                <RenderCell key={c.key}>{render(r.key, c.key)}</RenderCell>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RenderCell({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
