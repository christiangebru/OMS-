import clsx from "clsx";
import type { ClothingTypeConfig, EmbroideryDensity, EmbroideryType } from "../lib/types";

/** What the embroidery on one garment is: it sets the embroiderer's and designer's pay. */
export type EmbroiderySpecs = {
  embroideryType?: EmbroideryType | "";
  embroideryWidthCm?: number | null;
  embroideryLengthCm?: number | null;
  embroideryDensity?: EmbroideryDensity | "";
};

export const EMBROIDERY_TYPES: Array<{ id: EmbroideryType; label: string }> = [
  { id: "neck_wrists", label: "Neck + wrists" },
  { id: "neck_wrists_bottom", label: "Neck + wrists + bottom" },
  { id: "full", label: "Full / top to bottom" },
  { id: "netela_border", label: "Netela border" },
  { id: "custom", label: "Custom / abstract" }
];

export const DENSITIES: Array<{ id: EmbroideryDensity; label: string }> = [
  { id: "light", label: "Light" },
  { id: "normal", label: "Normal" },
  { id: "heavy", label: "Heavy" }
];

export function embroideryTypeLabel(id?: string) {
  return EMBROIDERY_TYPES.find((t) => t.id === id)?.label || "";
}

/** One line for spec sheets and lists: "Full / top to bottom · 52 cm wide · 120 cm long · heavy". */
export function embroiderySummary(s: EmbroiderySpecs) {
  if (!s.embroideryType) return "";
  return [
    embroideryTypeLabel(s.embroideryType),
    s.embroideryWidthCm ? `${s.embroideryWidthCm} cm wide` : "",
    s.embroideryLengthCm ? `${s.embroideryLengthCm} cm long` : "",
    s.embroideryDensity || ""
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Does this garment's type go through embroidery? */
export function typeHasEmbroidery(types: ClothingTypeConfig[], item: { clothingCode?: string; clothingType?: string }) {
  const code = String(item.clothingCode || "").toLowerCase();
  const t =
    types.find((c) => c.key === code) ||
    types.find((c) => c.label.toLowerCase() === String(item.clothingType || "").toLowerCase());
  if (!t) return false;
  return t.includesEmbroidery || (t.stageSequence || []).includes("EMBROIDERY");
}

function cm(v: string) {
  if (v.trim() === "") return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function EmbroiderySpecsFields({
  value,
  onChange
}: {
  value: EmbroiderySpecs;
  onChange: (patch: EmbroiderySpecs) => void;
}) {
  const chip = (active: boolean) =>
    clsx(
      "min-h-11 rounded-control px-3 py-1.5 text-sm font-medium",
      active ? "bg-accent text-white" : "bg-canvas text-ink-muted hover:text-ink"
    );
  return (
    <fieldset className="space-y-3 rounded-lg border border-line p-3">
      <legend className="px-1 text-sm font-semibold text-ink">Embroidery</legend>
      <div>
        <p className="ui-label">Type</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {EMBROIDERY_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={value.embroideryType === t.id}
              className={chip(value.embroideryType === t.id)}
              onClick={() =>
                onChange(
                  value.embroideryType === t.id
                    ? { embroideryType: "" }
                    : { embroideryType: t.id, embroideryDensity: value.embroideryDensity || "normal" }
                )
              }
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="ui-label">Width (cm)</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            className="ui-input mt-1"
            value={value.embroideryWidthCm ?? ""}
            onChange={(e) => onChange({ embroideryWidthCm: cm(e.target.value) })}
          />
        </label>
        <label className="block">
          <span className="ui-label">Length, top to bottom (cm)</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            className="ui-input mt-1"
            value={value.embroideryLengthCm ?? ""}
            onChange={(e) => onChange({ embroideryLengthCm: cm(e.target.value) })}
          />
        </label>
      </div>
      {value.embroideryType && !value.embroideryWidthCm && (
        <p className="rounded-control bg-amber-50 p-2 text-sm text-amber-900">
          Add the width: it sets the price the embroiderer is paid. Without it the pay waits.
        </p>
      )}
      <div>
        <p className="ui-label">Density</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {DENSITIES.map((d) => (
            <button
              key={d.id}
              type="button"
              aria-pressed={(value.embroideryDensity || (value.embroideryType ? "normal" : "")) === d.id}
              className={chip((value.embroideryDensity || (value.embroideryType ? "normal" : "")) === d.id)}
              onClick={() => onChange({ embroideryDensity: d.id })}
            >
              {d.label}
            </button>
          ))}
        </div>
      </div>
    </fieldset>
  );
}
