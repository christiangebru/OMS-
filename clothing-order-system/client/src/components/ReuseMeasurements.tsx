import { useState } from "react";
import { itemMeasureValues } from "@/lib/measurementSchema";
import type { Customer } from "@/lib/types";
import { formatDate, shortOrderId, typeName } from "@/lib/format";

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const isNumber = (v: unknown) => /^\s*\d+(\.\d+)?\s*$/.test(String(v ?? ""));

/**
 * Past measurements of the person who will wear this cloth, from any garment
 * ordered before. Never another family member's, and never from the order
 * being written now.
 */
export function ReuseMeasurements({
  customer,
  wearer,
  fields,
  onUse
}: {
  customer: Customer | null;
  /** Empty when the customer wears it. */
  wearer: string;
  /** The measurements this garment asks for. */
  fields: string[];
  onUse: (values: Record<string, string>, from: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!customer) return null;

  const pick = (values: Record<string, unknown>) =>
    Object.fromEntries(fields.filter((k) => isNumber(values[k])).map((k) => [k, String(values[k])]));

  const past = (customer.orders || [])
    .filter((o) => !(o as { cancelledAt?: string | null }).cancelledAt)
    .flatMap((o) =>
      (o.items || [])
        .filter((it) => it.measurements && it.itemKind !== "part" && it.itemKind !== "accessory")
        .filter((it) => sameName((it as { wearerName?: string }).wearerName || "", wearer))
        .map((it) => ({
          key: it._id || `${o.orderId}-${it.clothingCode}`,
          title: typeName(it.clothingType),
          detail: `${shortOrderId(o.orderId)} · ${formatDate(o.createdAt)}`,
          at: o.createdAt,
          values: pick(itemMeasureValues(it.measurements as Record<string, unknown>))
        }))
    );
  // Profiles saved on the customer page belong to the customer themselves.
  const saved = (wearer ? [] : customer.measurements || []).map((m) => ({
    key: m._id || m.recordedAt,
    title: "Saved measurements",
    detail: formatDate(m.recordedAt),
    at: m.recordedAt,
    values: pick({
      ...m.fields,
      chest: m.chest,
      bust: m.chest,
      waist: m.waist,
      hip: m.hip,
      shoulder: m.shoulder,
      sleeveLength: m.sleeveLength,
      inseam: m.inseam,
      neck: m.neck
    })
  }));
  const list = [...past, ...saved].filter((r) => Object.keys(r.values).length).sort((a, b) => b.at.localeCompare(a.at));
  const name = wearer || customer.name;

  return (
    <section className="rounded-xl border border-line p-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm font-semibold text-accent"
      >
        Reuse previous measurements
        <span aria-hidden>{open ? "▴" : "▾"}</span>
      </button>
      {open &&
        (list.length ? (
          <ul className="mt-2 space-y-2">
            {list.map((r) => (
              <li key={r.key}>
                <button
                  type="button"
                  className="flex min-h-12 w-full items-center justify-between gap-2 rounded-control border border-line px-3 py-2 text-left text-sm hover:bg-canvas"
                  onClick={() => {
                    onUse(r.values, r.at);
                    setOpen(false);
                  }}
                >
                  <span>
                    <span className="font-semibold text-ink">{r.title}</span>
                    <span className="block text-xs text-ink-muted">{r.detail}</span>
                  </span>
                  <span className="shrink-0 text-xs text-ink-muted">
                    {Object.keys(r.values).length} of {fields.length}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-ink-muted">No previous measurements for {name}.</p>
        ))}
    </section>
  );
}
