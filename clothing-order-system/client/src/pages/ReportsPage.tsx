import { dateLocale, tr } from "@/lib/i18n";
import { useEffect, useState, type ReactNode } from "react";
import { apiJson, describeApiError } from "@/lib/api";
import { PageHeader, ErrorState, Skeleton } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { TrendCard, type TrendPoint } from "@/components/TrendCard";
import { DateField } from "@/components/ui/DateField";
import { dayDate, plusDays, today } from "@/lib/day";
import { Tabs, FilterChips } from "@/components/ui/FilterChips";
import { formatDate, formatMoney, stageLabel, typeName } from "@/lib/format";
import clsx from "clsx";

type Count = { name: string; value: number };
interface Report {
  from: string;
  to: string;
  orders: { taken: number; garments: number; delivered: number; onTime: number; lateNow: number; cancelled: number; cancelReasons: Count[]; byType: Count[]; days?: number | null; rush?: number; weekday?: number[] };
  workshop: { steps: number; alterations: number; byStage: Array<{ stage: string; done: number; hours: number }>; byWorker: Count[]; makers: Array<{ name: string; trips: number; late: number }> };
  customers: { new: number; ordered: number; returning?: number; top: Array<{ name: string; orders: number; value?: number }> };
  money?: { received: number; orderValue: number; discounts: number; owedNow: number; workersEarned: number; byMethod: Count[]; monthly: boolean; trend: Count[]; fabricCost?: number; averageOrder?: number; averagePrice?: Array<Count & { pieces: number }> };
  // Not sent by an older server.
  garments?: Garments;
  fabric?: Fabric;
  trend?: { by: "day" | "week" | "month" | "year"; points: TrendPoint[] };
  before?: Omit<TrendPoint, "at">;
}
interface Garments {
  total: number;
  dress: number;
  shirt: number;
  trouser: number;
  readyMade: number;
  byType: Count[];
  byAudience: Count[];
  byColor: Count[];
  sizes: Array<{
    chart: string;
    pieces: number;
    sizes: Array<{ size: string; value: number }>;
    ranges: Array<{ key: string; from: number; middle: number; to: number; measured: number }>;
  }>;
}
interface Fabric {
  meters: number;
  lining: number;
  byFabric: Array<{ name: string; meters: number; pieces: number }>;
  byKind: Array<{ name: string; meters: number; pieces: number }>;
  unknown: number;
  own: number;
  bought: Count[];
}

const PERIODS = [
  { id: "week", label: "Last 7 days" },
  { id: "month", label: "This month" },
  { id: "last", label: "Last month" },
  { id: "year", label: "This year" },
  { id: "custom", label: "Choose dates" }
] as const;
type Period = (typeof PERIODS)[number]["id"];

const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function range(p: Exclude<Period, "custom">) {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  if (p === "week") return { from: day(new Date(y, m, now.getDate() - 6)), to: day(now) };
  if (p === "last") return { from: day(new Date(y, m - 1, 1)), to: day(new Date(y, m, 0)) };
  if (p === "year") return { from: day(new Date(y, 0, 1)), to: day(now) };
  return { from: day(new Date(y, m, 1)), to: day(now) };
}

type Section = "money" | "garments" | "fabric" | "orders" | "workshop" | "customers";

/** Everything that happened in a period, one subject at a time. */
export function ReportsPage() {
  const [period, setPeriod] = useState<Period>("month");
  const [dates, setDates] = useState(() => range("month"));
  const [section, setSection] = useState<Section | "">("");
  const [data, setData] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    setData(null);
    setErr(null);
    apiJson<Report>(`/api/reports?from=${dates.from}&to=${dates.to}`)
      .then((d) => !stale && setData(d))
      .catch((e) => !stale && setErr(describeApiError(e, "Could not load the report")));
    return () => {
      stale = true;
    };
  }, [dates]);

  const choose = (p: Period) => {
    setPeriod(p);
    if (p !== "custom") setDates(range(p));
  };

  const tabs = [
    ...(data?.money ? [{ id: "money" as const, label: "Money" }] : []),
    ...(data?.garments ? [{ id: "garments" as const, label: "Garments" }] : []),
    ...(data?.fabric ? [{ id: "fabric" as const, label: "Fabric" }] : []),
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
        <FilterChips options={[...PERIODS]} value={period} onChange={choose} ariaLabel="Period" />
        {period === "custom" && (
          <div className="mt-2 grid max-w-md grid-cols-2 gap-3">
            <label className="block">
              <span className="ui-label">From</span>
              <DateField className="ui-input" required value={dates.from} max={dates.to} onChange={(e) => setDates((d) => ({ ...d, from: e.target.value }))} />
            </label>
            <label className="block">
              <span className="ui-label">To</span>
              <DateField className="ui-input" required value={dates.to} min={dates.from} max={today()} onChange={(e) => setDates((d) => ({ ...d, to: e.target.value }))} />
            </label>
          </div>
        )}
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
          {open === "money" && data.money && <Money m={data.money} d={data} />}
          {open === "garments" && data.garments && <GarmentsTab g={data.garments} d={data} />}
          {open === "fabric" && data.fabric && <FabricTab f={data.fabric} d={data} />}
          {open === "orders" && <Orders o={data.orders} d={data} />}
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

const KINDS: Record<string, string> = { dress: "Dresses", shirt: "Shirts", trouser: "Trousers", belt: "Belts" };
const AUDIENCES: Record<string, string> = { women: "Women", men: "Men", kids_girl: "Girls", kids_boy: "Boys" };
const CHART_NAMES: Record<string, string> = { womens_dress: "Women's dress sizes", mens_shirt: "Men's shirt sizes", girls_dress: "Girls' dress sizes", boys_shirt: "Boys' shirt sizes" };
const BOUGHT: Record<string, string> = { netela: "Plain menen netela", netela_tilet: "Tilet netela (without a dress)" };
const BODY: Record<string, string> = { breast: "Breast", chest: "Chest", waist: "Waist", length: "Length" };
const sizeName = (s: string) => (s === "custom" ? "Bigger than XL" : s || "No size taken yet");
const formatMeters = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 1 })} m`;

/** "3 more than before": this period against the same number of days before it. */
function change(now: number, was: number | undefined, format: (n: number) => string = String) {
  if (was === undefined) return undefined;
  const diff = Math.round((now - was) * 10) / 10;
  return diff === 0 ? "same as before" : diff > 0 ? `${format(diff)} more than before` : `${format(-diff)} less than before`;
}

function GarmentsTab({ g, d }: { g: Garments; d: Report }) {
  const note = (n: number, was?: number) => change(n, was);
  return (
    <div className="space-y-4">
      <Figures
        items={[
          { label: "All garments", value: String(g.total), note: note(g.total, d.before?.garments) },
          { label: "Dresses", value: String(g.dress), note: note(g.dress, d.before?.dress) },
          { label: "Shirts", value: String(g.shirt), note: note(g.shirt, d.before?.shirt) },
          { label: "Trousers", value: String(g.trouser), note: note(g.trouser, d.before?.trouser) }
        ]}
      />
      <Compared d={d} />
      {g.readyMade > 0 && <p className="text-sm text-ink-muted">{`${g.readyMade} of these are ready-made for the shop.`}</p>}
      {d.trend && (
        <TrendCard
          trend={d.trend}
          measures={[
            { id: "garments", label: "All garments" },
            { id: "dress", label: "Dresses" },
            { id: "shirt", label: "Shirts" },
            { id: "trouser", label: "Trousers" }
          ]}
        />
      )}
      <Card title="What was ordered" empty={!g.byType.length}>
        <Bars rows={g.byType.map((x) => ({ name: typeName(x.name), value: x.value }))} />
      </Card>
      {g.sizes.length > 0 && (
        <div className="grid items-start gap-4 md:grid-cols-2">
          {g.sizes.map((s) => (
            <SizeCard key={s.chart} s={s} />
          ))}
        </div>
      )}
      <div className="grid items-start gap-4 md:grid-cols-2">
        <Card title="Colours" empty={!g.byColor.length}>
          <Bars rows={g.byColor} />
        </Card>
        <Card title="Who it is for" empty={!g.byAudience.length}>
          <Bars rows={g.byAudience.map((x) => ({ name: AUDIENCES[x.name] || x.name, value: x.value }))} />
        </Card>
      </div>
    </div>
  );
}

function SizeCard({ s }: { s: Garments["sizes"][number] }) {
  // S to XL always show, so a size nobody ordered is seen too.
  const rows = s.sizes.filter((x) => x.value || (x.size && x.size !== "custom"));
  return (
    <Card title={CHART_NAMES[s.chart] || s.chart}>
      <Bars rows={rows.map((x) => ({ name: sizeName(x.size), value: x.value, note: x.value ? `${Math.round((x.value / s.pieces) * 100)}%` : "" }))} />
      {s.ranges.length > 0 && (
        <table className="mt-5 w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-ink-muted">
              <th className="py-2 font-medium">Size range (cm)</th>
              <th className="py-2 text-right font-medium">Smallest</th>
              <th className="py-2 text-right font-medium">Middle</th>
              <th className="py-2 text-right font-medium">Largest</th>
            </tr>
          </thead>
          <tbody>
            {s.ranges.map((x) => (
              <tr key={x.key} className="border-b border-line last:border-0">
                <td className="py-2 text-ink">{BODY[x.key] || x.key}</td>
                <td className="py-2 text-right tabular text-ink">{x.from}</td>
                <td className="py-2 text-right font-semibold tabular text-ink">{x.middle}</td>
                <td className="py-2 text-right tabular text-ink">{x.to}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function FabricTab({ f, d }: { f: Fabric; d: Report }) {
  const pieces = (n: number) => `${n} piece${n === 1 ? "" : "s"}`;
  const rows = (list: Fabric["byFabric"]) => list.map((x) => ({ name: KINDS[x.name] || x.name || "Fabric not chosen", value: x.meters, note: pieces(x.pieces) }));
  return (
    <div className="space-y-4">
      <Figures
        items={[
          { label: "Fabric needed", value: formatMeters(f.meters), note: change(f.meters, d.before?.meters, formatMeters) },
          { label: "Geber (lining)", value: formatMeters(f.lining), note: "for dresses" },
          { label: "Netelas to buy", value: String(f.bought.reduce((n, b) => n + b.value, 0)) },
          { label: "Customer's own cloth", value: String(f.own), note: "garments, not counted" }
        ]}
      />
      <Compared d={d} />
      <p className="text-sm text-ink-muted">Worked out from your size table, for everything ordered in this period. Trousers use the maker's own cloth.</p>
      {f.unknown > 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          {`${pieces(f.unknown)} not counted: no size was taken, or it is bigger than XL.`}
        </p>
      )}
      <Card title="By fabric" empty={!f.byFabric.length}>
        <Bars rows={rows(f.byFabric)} format={formatMeters} />
      </Card>
      {d.trend && <TrendCard title="Fabric over time" trend={d.trend} measures={[{ id: "meters", label: "Fabric", format: formatMeters }]} />}
      <Card title="By garment" empty={!f.byKind.length}>
        <Bars rows={rows(f.byKind)} format={formatMeters} />
      </Card>
      {f.bought.length > 0 && (
        <Card title="Netelas to buy">
          <Bars rows={f.bought.map((b) => ({ name: BOUGHT[b.name] || b.name, value: b.value }))} />
        </Card>
      )}
    </div>
  );
}

/** Which days "before" means. */
function Compared({ d }: { d: Report }) {
  if (!d.before) return null;
  const from = dayDate(d.from);
  const days = Math.round((dayDate(d.to).getTime() - from.getTime()) / 864e5) + 1;
  return <p className="text-xs text-ink-muted">{`“Before” is ${formatDate(dayDate(plusDays(d.from, -days)))} to ${formatDate(dayDate(plusDays(d.from, -1)))}.`}</p>;
}

function Money({ m, d }: { m: NonNullable<Report["money"]>; d: Report }) {
  const label = (key: string) =>
    m.monthly
      ? new Date(`${key}-01T00:00:00`).toLocaleDateString(dateLocale, { month: "long" })
      : new Date(`${key}T00:00:00`).toLocaleDateString(dateLocale, { month: "short", day: "numeric" });
  return (
    <div className="space-y-4">
      <Figures
        items={[
          { label: "Money received", value: formatMoney(m.received), note: change(m.received, d.before?.received, formatMoney) },
          { label: "New orders worth", value: formatMoney(m.orderValue), note: m.discounts ? `after ${formatMoney(m.discounts)} discounts` : undefined },
          { label: "Workers earned", value: formatMoney(m.workersEarned), note: "piece work" },
          { label: "Still owed today", value: formatMoney(m.owedNow), warn: m.owedNow > 0, note: "all orders, any date" },
          ...(m.averageOrder === undefined ? [] : [{ label: "Average order", value: formatMoney(m.averageOrder) }]),
          ...(m.fabricCost === undefined ? [] : [{ label: "Fabric cost", value: formatMoney(m.fabricCost), note: "from the price estimates" }])
        ]}
      />
      <Compared d={d} />
      {d.trend ? (
        <TrendCard title="Money received over time" trend={d.trend} measures={[{ id: "received", label: "Money received", format: formatMoney }]} />
      ) : (
      <Card title={m.monthly ? "Received by month" : "Received by day"} empty={!m.trend.length}>
        <Bars rows={m.trend.map((t) => ({ name: label(t.name), value: t.value }))} format={formatMoney} />
      </Card>
      )}
      {m.averagePrice && m.averagePrice.length > 0 && (
        <Card title="Average price, before discounts">
          <Bars rows={m.averagePrice.map((x) => ({ name: typeName(x.name), value: x.value, note: `${x.pieces} piece${x.pieces === 1 ? "" : "s"}` }))} format={formatMoney} />
        </Card>
      )}
      <Card title="How customers paid" empty={!m.byMethod.length}>
        <Bars rows={m.byMethod.map((x) => ({ name: METHODS[x.name] || x.name, value: x.value }))} format={formatMoney} />
      </Card>
    </div>
  );
}

function Orders({ o, d }: { o: Report["orders"]; d: Report }) {
  return (
    <div className="space-y-4">
      <Figures
        items={[
          { label: "Orders taken", value: String(o.taken), note: `${o.garments} garments` },
          { label: "Handed over", value: String(o.delivered), note: o.delivered ? `${Math.round((o.onTime / o.delivered) * 100)}% on time` : undefined },
          { label: "Late right now", value: String(o.lateNow), warn: o.lateNow > 0 },
          { label: "Cancelled", value: String(o.cancelled) },
          ...(o.days === undefined ? [] : [{ label: "Order to hand-over", value: o.days === null ? "—" : `${o.days} day${o.days === 1 ? "" : "s"}`, note: "on average" }]),
          ...(o.rush === undefined ? [] : [{ label: "Rush orders", value: String(o.rush) }])
        ]}
      />
      {d.trend && <TrendCard title="Orders over time" trend={d.trend} measures={[{ id: "orders", label: "Orders" }]} />}
      {o.weekday && (
        <Card title="Busiest days of the week" empty={!o.taken}>
          {/* 5 January 2026 is a Monday. */}
          <Bars rows={o.weekday.map((value, i) => ({ name: new Date(2026, 0, 5 + i).toLocaleDateString(dateLocale, { weekday: "long" }), value }))} />
        </Card>
      )}
      {!d.garments && (
        <Card title="What was ordered" empty={!o.byType.length}>
          <Bars rows={o.byType.map((x) => ({ name: typeName(x.name), value: x.value }))} />
        </Card>
      )}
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
      <Figures items={[{ label: "New customers", value: String(c.new) }, { label: "Customers who ordered", value: String(c.ordered) }, ...(c.returning === undefined ? [] : [{ label: "Came back again", value: String(c.returning), note: "ordered before this period" }])]} />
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
  const g = d.garments;
  if (g) {
    block("Garments", [["All garments", g.total], ["Dresses", g.dress], ["Shirts", g.shirt], ["Trousers", g.trouser], ["Ready-made", g.readyMade]]);
    for (const s of g.sizes) {
      block(CHART_NAMES[s.chart] || s.chart, s.sizes.map((x) => [sizeName(x.size), x.value]));
      block("Size range (cm)", [["", "Smallest", "Middle", "Largest"], ...s.ranges.map((x) => [BODY[x.key] || x.key, x.from, x.middle, x.to])]);
    }
    block("Colours", g.byColor.map((x) => [x.name, x.value]));
    block("Who it is for", g.byAudience.map((x) => [AUDIENCES[x.name] || x.name, x.value]));
  }
  if (d.fabric) {
    const f = d.fabric;
    block("Fabric (meters)", [["Fabric needed", f.meters], ["Geber (lining)", f.lining], ...f.byFabric.map((x) => [x.name || "Fabric not chosen", x.meters])]);
    block("By garment", f.byKind.map((x) => [KINDS[x.name] || x.name, x.meters]));
    block("Netelas to buy", f.bought.map((x) => [BOUGHT[x.name] || x.name, x.value]));
  }
  if (d.trend) {
    const paid = Boolean(d.money);
    block("Over time", [
      ["From", "Orders", "All garments", "Dresses", "Shirts", "Trousers", "Fabric (meters)", ...(paid ? ["Money received"] : [])],
      ...d.trend.points.map((p) => [p.at, p.orders, p.garments, p.dress, p.shirt, p.trouser, p.meters, ...(paid ? [p.received ?? 0] : [])])
    ]);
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
