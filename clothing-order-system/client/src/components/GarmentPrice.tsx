import { Select } from "@/components/ui/Select";
import { formatMoney } from "@/lib/format";

/** What /api/pricing/quote answers. Costs (breakdown) are sent to the owner only. */
export type GarmentEstimate = {
  fabricCost: number | null;
  /** Pre-cut size, whether this garment has one, and the meters it takes. */
  size?: string;
  sized?: boolean;
  meters?: number | null;
  lowest: number | null;
  price: number | null;
  missing: string[];
  breakdown: { lines: Array<{ label: string; amount: number }>; cost: number; marginPercent: number } | null;
};

export type PriceQuote = {
  enabled: boolean;
  owner: boolean;
  garments: Array<GarmentEstimate | null>;
  discount: { total: number; percent: number; amount: number; payable: number; reasons: string[]; note: string };
};

type Priced = {
  unitPrice: number;
  fabricCost?: number | null;
  priceTouched?: boolean;
  fabricSize?: string;
  fabricMeters?: number | null;
};

/** Fabric cost and price of one garment on the last step of a new order. */
export function GarmentPrice({
  draft,
  stock,
  estimate,
  owner,
  onChange
}: {
  draft: Priced;
  stock: boolean;
  estimate?: GarmentEstimate | null;
  owner: boolean;
  onChange: (patch: Partial<Priced>) => void;
}) {
  const under = !stock && estimate?.lowest != null && draft.unitPrice < estimate.lowest;
  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-3">
        {estimate?.sized && (
          <label className="block w-40">
            <span className="ui-label">Cut size</span>
            <Select
              className="ui-input mt-1"
              value={draft.fabricSize || ""}
              onChange={(e) => onChange({ fabricSize: e.target.value, fabricCost: null })}
            >
              <option value="">
                Auto{!draft.fabricSize && estimate.size ? ` (${estimate.size === "custom" ? "custom" : estimate.size})` : ""}
              </option>
              {["S", "M", "L", "XL"].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
              <option value="custom">Custom</option>
            </Select>
          </label>
        )}
        {estimate?.sized && estimate.size === "custom" && (
          <label className="block w-40">
            <span className="ui-label">Meters to cut</span>
            <input
              className="ui-input mt-1 tabular"
              type="number"
              min={0}
              step="any"
              inputMode="decimal"
              value={draft.fabricMeters ?? ""}
              placeholder="0"
              onChange={(e) => onChange({ fabricMeters: e.target.value === "" ? null : Number(e.target.value), fabricCost: null })}
            />
          </label>
        )}
        {estimate && (
          <label className="block w-40">
            <span className="ui-label">Fabric cost</span>
            <input
              className="ui-input mt-1 tabular"
              type="number"
              min={0}
              inputMode="numeric"
              value={draft.fabricCost ?? estimate.fabricCost ?? ""}
              placeholder="0"
              onFocus={(e) => e.target.select()}
              onChange={(e) => onChange({ fabricCost: e.target.value === "" ? null : Number(e.target.value) })}
            />
          </label>
        )}
        <label className="block w-40">
          <span className="ui-label">{stock ? "Sale price per piece" : "Price"}</span>
          <input
            className="ui-input mt-1 tabular"
            type="number"
            min={0}
            inputMode="numeric"
            value={draft.unitPrice || ""}
            placeholder="0"
            onFocus={(e) => e.target.select()}
            onChange={(e) => onChange({ unitPrice: Number(e.target.value) || 0, priceTouched: true })}
          />
        </label>
      </div>
      {estimate?.price != null && draft.unitPrice !== estimate.price && (
        <button
          type="button"
          className="text-xs font-medium text-accent underline"
          onClick={() => onChange({ unitPrice: estimate.price!, priceTouched: false })}
        >
          Use the estimate, {formatMoney(estimate.price)}
        </button>
      )}
      {under && (
        <p className="rounded-control bg-amber-50 p-2 text-sm text-amber-900">
          Lowest price is {formatMoney(estimate!.lowest)}.{owner ? "" : " Only the owner can go below it."}
        </p>
      )}
      {estimate?.sized && estimate.meters ? (
        <p className="text-xs text-ink-muted">
          Size {estimate.size}, {estimate.meters} m of fabric.
        </p>
      ) : null}
      {estimate && estimate.missing.length > 0 && (
        <p className="rounded-control bg-amber-50 p-2 text-sm text-amber-900">
          No estimate: {estimate.missing.join(". ")}.
        </p>
      )}
      {estimate?.breakdown && (
        <details className="text-xs text-ink-muted">
          <summary className="cursor-pointer">
            Cost {formatMoney(estimate.breakdown.cost)}, lowest {formatMoney(estimate.lowest)}
          </summary>
          <ul className="mt-1">
            {estimate.breakdown.lines.map((l, i) => (
              <li key={i}>
                {l.label}: {formatMoney(l.amount)}
              </li>
            ))}
            <li>Margin: {estimate.breakdown.marginPercent}%</li>
          </ul>
        </details>
      )}
    </div>
  );
}
