import { MEASUREMENT_SCHEMAS, itemGenderToCategory, itemMeasureValues, type MeasurementCategory } from "@/lib/measurementSchema";
import type { Customer, Measurement } from "@/lib/types";
import { formatDate, shortOrderId } from "@/lib/format";

type Source = { at: number; from: string; who: string; category: MeasurementCategory; values: Record<string, string> };

const NAMES: Record<MeasurementCategory, string> = { male: "Male", female: "Female", child: "Child", baby: "Baby" };

/** Every time this customer (or family member) was measured: garments ordered and saved profiles. */
function sources(customer: Customer): Source[] {
  const fromOrders = (customer.orders || [])
    .filter((o) => !o.cancelledAt)
    .flatMap((o) =>
      (o.items || [])
        .filter((it) => it.measurements)
        .map((it) => {
          const m = it.measurements as Record<string, unknown>;
          return {
            at: new Date(o.createdAt).getTime(),
            from: shortOrderId(o.orderId),
            who: (it as { wearerName?: string }).wearerName || "",
            category: itemGenderToCategory(m.gender as string | undefined, it.size),
            values: itemMeasureValues(m)
          };
        })
    );
  const fromProfiles = (customer.measurements || []).map((p: Measurement) => {
    const category = (p.category && p.category in NAMES ? p.category : "male") as MeasurementCategory;
    const values: Record<string, string> = {};
    for (const f of MEASUREMENT_SCHEMAS[category].flatMap((g) => g.fields)) {
      const raw = f.store === "column" && f.column ? p[f.column] : p.fields?.[f.key];
      if (raw != null && raw !== "") values[f.key] = String(raw);
    }
    return { at: new Date(p.recordedAt).getTime(), from: "Saved", who: "", category, values };
  });
  // Old records can hold a whole pasted row in one box; only single numbers are comparable.
  return [...fromOrders, ...fromProfiles]
    .map((s) => ({ ...s, values: Object.fromEntries(Object.entries(s.values).filter(([, v]) => /^\s*\d+(\.\d+)?\s*$/.test(v))) }))
    .sort((a, b) => b.at - a.at);
}

/**
 * The measurements last used, and beside each one that has changed, what it
 * was before.
 */
export function MeasurementHistory({ customer }: { customer: Customer }) {
  const groups = new Map<string, Source[]>();
  for (const s of sources(customer)) {
    const key = `${s.who}|${s.category}`;
    groups.set(key, [...(groups.get(key) || []), s]);
  }

  const cards = [...groups].flatMap(([key, list]) => {
    const rows = MEASUREMENT_SCHEMAS[list[0].category]
      .flatMap((g) => g.fields)
      .flatMap((f) => {
        const now = list.find((s) => s.values[f.key]);
        if (!now) return [];
        const before = list.find((s) => s.at < now.at && s.values[f.key] && Number(s.values[f.key]) !== Number(now.values[f.key]));
        const diff = before ? Math.round((Number(now.values[f.key]) - Number(before.values[f.key])) * 10) / 10 : 0;
        return [{ field: f, value: now.values[f.key], before, diff }];
      });
    return rows.length ? [{ key, latest: list[0], rows, changed: rows.some((r) => r.before) }] : [];
  });
  if (!cards.length) return null;

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {cards.map(({ key, latest, rows, changed }) => (
        <section key={key} className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
          <h2 className="text-base font-semibold text-ink">
            {latest.who ? `${latest.who} · measurements` : "Measurements"}
          </h2>
          <p className="text-sm text-ink-muted">
            {NAMES[latest.category]} · last used {formatDate(new Date(latest.at).toISOString())} · {latest.from}
          </p>
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-muted">
                <th className="py-1.5 font-medium">cm</th>
                <th className="py-1.5 text-right font-medium">Latest</th>
                {changed && <th className="py-1.5 pl-4 text-right font-medium">Before</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ field, value, before, diff }) => (
                <tr key={field.key} className={before ? "border-b border-line bg-amber-50" : "border-b border-line"}>
                  <td className="py-2 pr-2 text-ink">{field.label}</td>
                  <td className="py-2 text-right text-base font-semibold tabular text-ink">{value}</td>
                  {changed && (
                    <td className="py-2 pl-4 pr-1 text-right tabular text-ink-muted">
                      {before ? (
                        <>
                          {before.values[field.key]}
                          {Number.isFinite(diff) && diff !== 0 && (
                            <span className="ml-1.5 text-xs font-semibold text-amber-900">
                              {diff > 0 ? "▲" : "▼"} {Math.abs(diff)}
                            </span>
                          )}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
