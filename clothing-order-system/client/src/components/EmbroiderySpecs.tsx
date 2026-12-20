import clsx from "clsx";
import { useEffect } from "react";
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

/** Width ranges (the payroll price list's bands). Each button stores a width inside its range. */
export const WIDTH_RANGES = [
  { cm: 25, min: 0, max: 29, label: "Under 30 cm" },
  { cm: 35, min: 30, max: 39, label: "30–39 cm" },
  { cm: 45, min: 40, max: 49, label: "40–49 cm" },
  { cm: 55, min: 50, max: 59, label: "50–59 cm" },
  { cm: 65, min: 60, max: 69, label: "60–69 cm" },
  { cm: 75, min: 70, max: Infinity, label: "70 cm or more" }
];

export function widthRange(cm?: number | null) {
  return cm ? WIDTH_RANGES.find((r) => cm >= r.min && cm <= r.max) : undefined;
}

export function embroideryTypeLabel(id?: string) {
  return EMBROIDERY_TYPES.find((t) => t.id === id)?.label || "";
}

/** One line for spec sheets and lists: "Full / top to bottom · 52 cm wide · 120 cm long · heavy". */
export function embroiderySummary(s: EmbroiderySpecs) {
  if (!s.embroideryType) return "";
  return [
    embroideryTypeLabel(s.embroideryType),
    s.embroideryWidthCm ? `${widthRange(s.embroideryWidthCm)?.label} wide` : "",
    s.embroideryLengthCm ? `${s.embroideryLengthCm} cm long` : "",
    s.embroideryDensity || ""
  ]
    .filter(Boolean)
    .join(" · ");
}

/** A netela is only embroidered along its border. */
export function isNetelaItem(item: { clothingCode?: string; clothingType?: string }) {
  return /^netela/i.test(String(item.clothingCode || item.clothingType || ""));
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

export function EmbroiderySpecsFields({
  value,
  netela = false,
  onChange
}: {
  value: EmbroiderySpecs;
  netela?: boolean;
  onChange: (patch: EmbroiderySpecs) => void;
}) {
  const chip = (active: boolean) =>
    clsx(
      "min-h-11 rounded-control px-3 py-1.5 text-sm font-medium",
      active ? "bg-accent text-white" : "bg-canvas text-ink-muted hover:text-ink"
    );
  const types = EMBROIDERY_TYPES.filter((t) => (t.id === "netela_border") === netela);

  // There is nothing to choose on a netela, so its one type is filled in.
  const unset = netela && value.embroideryType !== "netela_border";
  useEffect(() => {
    if (unset) onChange({ embroideryType: "netela_border", embroideryDensity: value.embroideryDensity || "normal" });
  }, [unset]);

  return (
    <fieldset className="space-y-3 rounded-lg border border-line p-3">
      <legend className="px-1 text-sm font-semibold text-ink">Embroidery</legend>
      <div>
        <p className="ui-label">Type</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {types.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={value.embroideryType === t.id}
              className={chip(value.embroideryType === t.id)}
              onClick={() =>
                !netela &&
                onChange(
                  value.embroideryType === t.id
                    ? { embroideryType: "", embroideryDensity: "" }
                    : { embroideryType: t.id, embroideryDensity: value.embroideryDensity || "normal" }
                )
              }
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="ui-label">Width</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {WIDTH_RANGES.map((r) => {
            const on = widthRange(value.embroideryWidthCm) === r;
            return (
              <button
                key={r.cm}
                type="button"
                aria-pressed={on}
                className={chip(on)}
                onClick={() => onChange({ embroideryWidthCm: on ? null : r.cm })}
              >
                {r.label}
              </button>
            );
          })}
        </div>
      </div>
      {value.embroideryType && !value.embroideryWidthCm && (
        <p className="max-sm:hidden rounded-control bg-amber-50 p-2 text-sm text-amber-900">
          Pick a width: it sets the price and the embroiderer's pay.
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
