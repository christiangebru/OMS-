import { dateLocale, tr } from "@/lib/i18n";
import { useEffect, useState, type ReactNode } from "react";
import { apiJson, describeApiError } from "@/lib/api";
import { PageHeader, ErrorState, Skeleton } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { Tabs, FilterChips } from "@/components/ui/FilterChips";
import { formatDate, formatMoney, stageLabel, typeName } from "@/lib/format";
import clsx from "clsx";

type Count = { name: string; value: number };
interface Report {
  from: string;
  to: string;
  orders: { taken: number; garments: number; delivered: number; onTime: number; lateNow: number; cancelled: number; cancelReasons: Count[]; byType: Count[] };
  workshop: { steps: number; alterations: number; byStage: Array<{ stage: string; done: number; hours: number }>; byWorker: Count[]; makers: Array<{ name: string; trips: number; late: number }> };
  customers: { new: number; ordered: number; top: Array<{ name: string; orders: number; value?: number }> };
  money?: { received: number; orderValue: number; discounts: number; owedNow: number; workersEarned: number; byMethod: Count[]; monthly: boolean; trend: Count[] };
}

const PERIODS = [
  { id: "week", label: "Last 7 days" },
  { id: "month", label: "This month" },
  { id: "last", label: "Last month" },
  { id: "year", label: "This year" }
] as const;
type Period = (typeof PERIODS)[number]["id"];

const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function range(p: Period) {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  if (p === "week") return { from: day(new Date(y, m, now.getDate() - 6)), to: day(now) };
  if (p === "last") return { from: day(new Date(y, m - 1, 1)), to: day(new Date(y, m, 0)) };
  if (p === "year") return { from: day(new Date(y, 0, 1)), to: day(now) };
  return { from: day(new Date(y, m, 1)), to: day(now) };
}

type Section = "money" | "orders" | "workshop" | "customers";

/** Everything that happened in a period, one subject at a time. */
export function ReportsPage() {
  const [period, setPeriod] = useState<Period>("month");
  const [section, setSection] = useState<Section | "">("");
  const [data, setData] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    const r = range(period);
    setData(null);
    setErr(null);
    apiJson<Report>(`/api/reports?from=${r.from}&to=${r.to}`)
      .then((d) => !stale && setData(d))
      .catch((e) => !stale && setErr(describeApiError(e, "Could not load the report")));
    return () => {
      stale = true;
    };
  }, [period]);

  const tabs = [
    ...(data?.money ? [{ id: "money" as const, label: "Money" }] : []),
    { id: "orders" as const, label: "Orders" },
    { id: "workshop" as const, label: "Workshop" },
    { id: "customers" as const, label: "Customers" }
  ];
  const open = tabs.find((t) => t.id === section)?.id || tabs[0].id;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader
        title="Reports"
        description={data ? `${formatDate(data.from)} to ${formatDate(data.to)}` : undefined}
        actions={
          data && (
            <div className="flex gap-2 print:hidden">
              <Button type="button" variant="secondary" size="sm" onClick={() => download(data)}>
                Download
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => window.print()}>
                Print
              </Button>
            </div>
          )
        }
      />
      <div className="print:hidden">
        <FilterChips options={[...PERIODS]} value={period} onChange={setPeriod} ariaLabel="Period" />
      </div>
      {err ? (
        <ErrorState message={err} />
      ) : !data ? (
        <Skeleton className="h-64" />
      ) : (
        <>
          <div className="print:hidden">
            <Tabs options={tabs} value={open} onChange={setSection} />
          </div>
          {open === "money" && data.money && <Money m={data.money} />}
          {open === "orders" && <Orders o={data.orders} />}
          {open === "workshop" && <Workshop w={data.workshop} />}
          {open === "customers" && <Customers c={data.customers} />}
        </>
      )}
    </div>
  );
}

function Figures({ items }: { items: Array<{ label: string; value: string; note?: string; warn?: boolean }> }) {
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((i) => (
        <div key={i.label} className="rounded-2xl border border-line bg-surface p-4">
          <dt className="text-sm text-ink-muted">{i.label}</dt>
          <dd className={clsx("mt-1 text-xl font-semibold tabular sm:text-2xl", i.warn ? "text-red-800" : "text-ink")}>{i.value}</dd>
          {i.note && <dd className="text-xs text-ink-muted">{i.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

function Card({ title, empty, children }: { title: string; empty?: boolean; children: ReactNode }) {
  return (
    <section className="break-inside-avoid rounded-2xl border border-line bg-surface p-5">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {empty ? <p className="py-6 text-center text-sm text-ink-muted">Nothing in this period.</p> : <div className="mt-3">{children}</div>}
    </section>
  );
}

/** Ranked bars with the figure written at the end of each. */
function Bars({ rows, format = String }: { rows: Array<{ name: string; value: number; note?: string }>; format?: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.name}>
          <div className="flex justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-ink">{r.name}</span>
            <span className="shrink-0 font-semibold tabular text-ink">
              {format(r.value)}
              {r.note && <span className="ml-2 font-normal text-ink-muted">{r.note}</span>}
            </span>
          </div>
          <div aria-hidden className="mt-1 h-2 rounded-full bg-canvas">
            <div className="h-full rounded-full bg-accent" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const METHODS: Record<string, string> = { cash: "Cash", telebirr: "Telebirr", bank: "Bank", cbe: "CBE", cbe_birr: "CBE Birr", bank_transfer: "Bank transfer", other: "Other" };

function Money({ m }: { m: NonNullable<Report["money"]> }) {
  const label = (key: string) =>
    m.monthly
      ? new Date(`${key}-01T00:00:00`).toLocaleDateString(dateLocale, { month: "long" })
      : new Date(`${key}T00:00:00`).toLocaleDateString(dateLocale, { month: "short", day: "numeric" });
  return (
    <div className="space-y-4">
      <Figures
        items={[
          { label: "Money received", value: formatMoney(m.received) },
          { label: "New orders worth", value: formatMoney(m.orderValue), note: m.discounts ? `after ${formatMoney(m.discounts)} discounts` : undefined },
          { label: "Workers earned", value: formatMoney(m.workersEarned), note: "piece work" },
          { label: "Still owed today", value: formatMoney(m.owedNow), warn: m.owedNow > 0, note: "all orders, any date" }
        ]}
      />
      <Card title={m.monthly ? "Received by month" : "Received by day"} empty={!m.trend.length}>
        <Bars rows={m.trend.map((t) => ({ name: label(t.name), value: t.value }))} format={formatMoney} />
      </Card>
      <Card title="How customers paid" empty={!m.byMethod.length}>
        <Bars rows={m.byMethod.map((x) => ({ name: METHODS[x.name] || x.name, value: x.value }))} format={formatMoney} />
      </Card>
    </div>
  );
}

function Orders({ o }: { o: Report["orders"] }) {
  return (
    <div className="space-y-4">
      <Figures
        items={[
          { label: "Orders taken", value: String(o.taken), note: `${o.garments} garments` },
          { label: "Handed over", value: String(o.delivered), note: o.delivered ? `${Math.round((o.onTime / o.delivered) * 100)}% on time` : undefined },
          { label: "Late right now", value: String(o.lateNow), warn: o.lateNow > 0 },
          { label: "Cancelled", value: String(o.cancelled) }
        ]}
      />
      <Card title="What was ordered" empty={!o.byType.length}>
        <Bars rows={o.byType.map((x) => ({ name: typeName(x.name), value: x.value }))} />
      </Card>
      {o.cancelReasons.length > 0 && (
        <Card title="Why orders were cancelled">
          <Bars rows={o.cancelReasons} />
        </Card>
      )}
    </div>
  );
}

function Workshop({ w }: { w: Report["workshop"] }) {
  return (
    <div className="space-y-4">
      <Figures
        items={[
          { label: "Steps finished", value: String(w.steps) },
          { label: "Sent back", value: String(w.alterations), note: "for alteration", warn: w.alterations > 0 },
          { label: "Trips to makers", value: String(w.makers.reduce((n, m) => n + m.trips, 0)) },
          { label: "Late from makers", value: String(w.makers.reduce((n, m) => n + m.late, 0)) }
        ]}
      />
      <Card title="Steps finished, and how long each takes" empty={!w.byStage.length}>
        <Bars rows={w.byStage.map((s) => ({ name: stageLabel(s.stage), value: s.done, note: s.hours < 1 ? "under 1 h" : s.hours < 24 ? `about ${Math.round(s.hours)} h` : `about ${Math.round(s.hours / 24)} days` }))} />
      </Card>
      <Card title="Finished by each worker" empty={!w.byWorker.length}>
        <Bars rows={w.byWorker} />
      </Card>
      {w.makers.length > 0 && (
        <Card title="Outside makers">
          <Bars rows={w.makers.map((m) => ({ name: m.name, value: m.trips, note: m.late ? `${m.late} late` : "" }))} />
        </Card>
      )}
    </div>
  );
}

function Customers({ c }: { c: Report["customers"] }) {
  const byValue = c.top.some((t) => t.value !== undefined);
  return (
    <div className="space-y-4">
      <Figures items={[{ label: "New customers", value: String(c.new) }, { label: "Customers who ordered", value: String(c.ordered) }]} />
      <Card title={byValue ? "Biggest customers" : "Most frequent customers"} empty={!c.top.length}>
        <Bars
          rows={c.top.map((t) => ({ name: t.name, value: byValue ? t.value || 0 : t.orders, note: byValue ? `${t.orders} order${t.orders === 1 ? "" : "s"}` : "" }))}
          format={byValue ? formatMoney : String}
        />
      </Card>
    </div>
  );
}

/** The whole report as a spreadsheet file, every section at once. */
function download(d: Report) {
  const rows: Array<Array<string | number>> = [["Report", d.from, d.to]];
  const block = (title: string, list: Array<Array<string | number>>) => rows.push([], [title], ...list);
  if (d.money) {
    const m = d.money;
    block("Money", [["Received", m.received], ["New orders worth", m.orderValue], ["Discounts", m.discounts], ["Workers earned", m.workersEarned], ["Still owed today", m.owedNow]]);
    block("Received over time", m.trend.map((t) => [t.name, t.value]));
    block("Payment method", m.byMethod.map((t) => [METHODS[t.name] || t.name, t.value]));
  }
  const o = d.orders;
  block("Orders", [["Taken", o.taken], ["Garments", o.garments], ["Handed over", o.delivered], ["On time", o.onTime], ["Late now", o.lateNow], ["Cancelled", o.cancelled]]);
  block("Ordered by type", o.byType.map((t) => [typeName(t.name), t.value]));
  block("Workshop steps (done, hours each)", d.workshop.byStage.map((s) => [stageLabel(s.stage), s.done, s.hours]));
  block("Finished by worker", d.workshop.byWorker.map((t) => [t.name, t.value]));
  block("Makers (trips, late)", d.workshop.makers.map((m) => [m.name, m.trips, m.late]));
  block("Top customers", d.customers.top.map((t) => [t.name, t.orders, t.value ?? ""]));
  // A leading = + - @ would be run as a formula by a spreadsheet.
  const cell = (v: string | number) => {
    const s = typeof v === "string" ? tr(v) : String(v);
    return `"${(typeof v === "string" && /^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  };
  const url = URL.createObjectURL(new Blob(["\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `loom-report-${d.from}-to-${d.to}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
