import { FormEvent, useEffect, useState } from "react";
import { apiJson, describeApiError } from "@/lib/api";
import { PageHeader, ErrorState, Skeleton } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { typeName } from "@/lib/format";
import { useToast } from "@/context/ToastContext";

/** Owner only: the figures the price estimator adds to the workshop's pay prices. */
type Settings = {
  configured: boolean;
  marginPercent: number;
  generalAmount: number;
  hasPayPrices: boolean;
  fabricNames: string[];
  types: Array<{ key: string; label: string }>;
  fabrics: Array<{ clothingType: string; fabric: string; price: number }>;
};

const cell = (type: string, fabric: string) => `${type}|${fabric}`;

export function PricingPage() {
  const { push } = useToast();
  const [data, setData] = useState<Settings | null>(null);
  const [margin, setMargin] = useState("");
  const [general, setGeneral] = useState("");
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function fill(s: Settings) {
    setData(s);
    setMargin(s.configured ? String(s.marginPercent) : "");
    setGeneral(s.configured ? String(s.generalAmount) : "");
    setPrices(Object.fromEntries(s.fabrics.map((f) => [cell(f.clothingType, f.fabric), String(f.price)])));
  }

  useEffect(() => {
    apiJson<Settings>("/api/pricing/settings")
      .then(fill)
      .catch((e) => setError(describeApiError(e)));
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const fabrics = Object.entries(prices)
        .filter(([, v]) => v.trim() !== "")
        .map(([k, v]) => {
          const [clothingType, fabric] = k.split("|");
          return { clothingType, fabric, price: Number(v) };
        });
      fill(
        await apiJson<Settings>("/api/pricing/settings", {
          method: "PUT",
          body: JSON.stringify({ marginPercent: Number(margin) || 0, generalAmount: Number(general) || 0, fabrics })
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

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Pricing" description="What the price estimate is built from. Orders already saved keep their price." />
      {error ? <ErrorState message={error} /> : !data ? <Skeleton className="h-40" /> : (
        <form onSubmit={save} className="space-y-6">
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
            <h2 className="text-base font-semibold text-ink">Fabric cost per piece (ETB)</h2>
            <p className="text-xs text-ink-muted">Leave empty for fabrics you don't use for that garment.</p>
            <table className="mt-3 w-full text-sm">
              <thead>
                <tr className="text-left text-ink-muted">
                  <th className="py-1 pr-2 font-medium">Garment</th>
                  {data.fabricNames.map((f) => <th key={f} className="py-1 pr-2 font-medium">{f}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.types.map((t) => (
                  <tr key={t.key} className="border-t border-line">
                    <th className="py-2 pr-2 text-left font-medium text-ink">{typeName(t.label)}</th>
                    {data.fabricNames.map((f) => (
                      <td key={f} className="py-2 pr-2">
                        {number(prices[cell(t.key, f)] || "", (v) => setPrices((p) => ({ ...p, [cell(t.key, f)]: v })), `${t.label}, ${f}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <Button type="submit" disabled={busy || margin.trim() === ""}>
            {busy ? "Saving…" : "Save pricing"}
          </Button>
        </form>
      )}
    </div>
  );
}
