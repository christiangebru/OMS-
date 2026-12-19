import { FormEvent, useEffect, useState } from "react";
import { apiJson, describeApiError } from "@/lib/api";
import { PageHeader, ErrorState, Skeleton } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { typeName } from "@/lib/format";
import { useToast } from "@/context/ToastContext";

/** Owner only: the figures the price estimator adds to the workshop's pay prices. */
type Row = { size: string } & Record<string, number | string | null>;
type Plan = {
  prices: Record<string, number | null>;
  charts: Record<string, Row[]>;
  beltMeters: number | null;
  bought: Record<string, number | null>;
};
type Settings = {
  configured: boolean;
  marginPercent: number;
  generalAmount: number;
  hasPayPrices: boolean;
  fabricNames: string[];
  charts: Array<{ key: string; label: string; limits: string[]; cuts: string[] }>;
  bought: Array<{ key: string; label: string }>;
  plan: Plan;
};

const COLUMN: Record<string, string> = {
  breast: "Breast up to (cm)",
  chest: "Chest up to (cm)",
  waist: "Waist up to (cm)",
  length: "Length up to (cm)",
  meters: "Fabric (m)",
  lining: "Geber (m)"
};

/** Every figure as text while editing, keyed by where it sits in the plan. */
function toFields(p: Plan) {
  const text = (v: unknown) => (v == null ? "" : String(v));
  const out: Record<string, string> = { belt: text(p.beltMeters) };
  for (const [k, v] of Object.entries(p.prices)) out[`price|${k}`] = text(v);
  for (const [k, v] of Object.entries(p.bought)) out[`bought|${k}`] = text(v);
  for (const [chart, rows] of Object.entries(p.charts)) {
    for (const { size, ...values } of rows) {
      for (const [k, v] of Object.entries(values)) out[`${chart}|${size}|${k}`] = text(v);
    }
  }
  return out;
}

function toPlan(p: Plan, fields: Record<string, string>): Plan {
  const num = (k: string) => (fields[k]?.trim() ? Number(fields[k]) : null);
  const each = (keys: Record<string, unknown>, prefix: string) =>
    Object.fromEntries(Object.keys(keys).map((k) => [k, num(`${prefix}|${k}`)]));
  return {
    prices: each(p.prices, "price"),
    bought: each(p.bought, "bought"),
    beltMeters: num("belt"),
    charts: Object.fromEntries(
      Object.entries(p.charts).map(([chart, rows]) => [
        chart,
        rows.map(({ size, ...values }) => ({ size, ...each(values, `${chart}|${size}`) }))
      ])
    )
  };
}

export function PricingPage() {
  const { push } = useToast();
  const [data, setData] = useState<Settings | null>(null);
  const [margin, setMargin] = useState("");
  const [general, setGeneral] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function fill(s: Settings) {
    setData(s);
    setMargin(s.configured ? String(s.marginPercent) : "");
    setGeneral(s.configured ? String(s.generalAmount) : "");
    setFields(toFields(s.plan));
  }

  useEffect(() => {
    apiJson<Settings>("/api/pricing/settings")
      .then(fill)
      .catch((e) => setError(describeApiError(e)));
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!data) return;
    setBusy(true);
    try {
      fill(
        await apiJson<Settings>("/api/pricing/settings", {
          method: "PUT",
          body: JSON.stringify({
            marginPercent: Number(margin) || 0,
            generalAmount: Number(general) || 0,
            plan: toPlan(data.plan, fields)
          })
        })
      );
      push("Pricing saved. New orders use these figures.", "ok");
    } catch (err) {
      push(describeApiError(err), "err");
    } finally {
      setBusy(false);
    }
  }

  const number = (value: string, onChange: (v: string) => void, label: string) => (
    <input
      className="ui-input tabular"
      type="number"
      min={0}
      step="any"
      inputMode="decimal"
      placeholder="0"
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
  const field = (key: string, label: string) =>
    number(fields[key] || "", (v) => setFields((f) => ({ ...f, [key]: v })), label);
  const labelled = (key: string, label: string) => (
    <label key={key} className="block">
      <span className="ui-label">{label}</span>
      {field(key, label)}
    </label>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Pricing" description="What the price estimate is built from. Orders already saved keep their price." />
      {error ? <ErrorState message={error} /> : !data ? <Skeleton className="h-40" /> : (
        <form onSubmit={save} className="space-y-8">
          {!data.hasPayPrices && (
            <p className="rounded-control bg-amber-50 p-3 text-sm text-amber-900">
              No pay prices yet. Add them under Payroll, Prices, or no estimate can be worked out.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="ui-label">Profit margin (%)</span>
              {number(margin, setMargin, "Profit margin (%)")}
            </label>
            <label className="block">
              <span className="ui-label">General amount per piece (ETB)</span>
              {number(general, setGeneral, "General amount per piece")}
              <span className="mt-1 block text-xs text-ink-muted">Small materials, rent, power, salaries and other costs.</span>
            </label>
          </div>

          <section>
            <h2 className="text-base font-semibold text-ink">Price per meter (ETB)</h2>
            <p className="text-xs text-ink-muted">150 cm rolls. Change these when a new roll costs more.</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-3">
              {[...data.fabricNames, "lining"].map((f) => labelled(`price|${f}`, f === "lining" ? "Geber" : f))}
            </div>
          </section>

          <section className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-ink">Cut sizes</h2>
              <p className="text-xs text-ink-muted">
                A customer gets the smallest size that fits every measurement. Bigger than XL is a custom cut.
              </p>
            </div>
            {data.charts.map((c) => (
              <div key={c.key} className="overflow-x-auto">
                <h3 className="text-sm font-semibold text-ink">{c.label}</h3>
                <table className="mt-1 w-full min-w-[32rem] text-sm">
                  <thead>
                    <tr className="text-left text-ink-muted">
                      <th className="py-1 pr-2 font-medium">Size</th>
                      {[...c.limits, ...c.cuts].map((k) => <th key={k} className="py-1 pr-2 font-medium">{COLUMN[k]}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {data.plan.charts[c.key].map((r) => (
                      <tr key={r.size} className="border-t border-line">
                        <th className="py-2 pr-2 text-left font-medium text-ink">{r.size}</th>
                        {[...c.limits, ...c.cuts].map((k) => (
                          <td key={k} className="py-2 pr-2">{field(`${c.key}|${r.size}|${k}`, `${c.label} ${r.size}, ${COLUMN[k]}`)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            <div className="max-w-[12rem]">{labelled("belt", "Fabric per belt (m)")}</div>
          </section>

          <section>
            <h2 className="text-base font-semibold text-ink">Bought ready (ETB each)</h2>
            <p className="text-xs text-ink-muted">What you pay for one before it is embroidered or finished.</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {data.bought.map((b) => labelled(`bought|${b.key}`, typeName(b.label)))}
            </div>
          </section>

          <Button type="submit" disabled={busy || margin.trim() === ""}>
            {busy ? "Saving…" : "Save pricing"}
          </Button>
        </form>
      )}
    </div>
  );
}
