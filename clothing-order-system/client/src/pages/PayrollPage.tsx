import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { apiJson, describeApiError } from "@/lib/api";
import { formatDate, stageLabel } from "@/lib/format";
import { PageHeader, EmptyState, ErrorState, Skeleton, Badge } from "@/components/ui/PageHeader";
import { Tabs } from "@/components/ui/FilterChips";
import { Button } from "@/components/ui/Button";
import { PriceListsPanel } from "@/components/PayrollPriceLists";

/**
 * Payroll (owner only). Pay is written by the scans: a paid step scanned out
 * adds a line to that worker's pay log. Here the owner sees what everyone is
 * owed, records payments, advances, salaries and corrections, and closes the
 * week on payday.
 */

type Scope = "staff" | "offsite";

type SummaryRow = {
  _id: string;
  name: string;
  phone: string;
  active: boolean;
  role?: string;
  payType?: "piece" | "salary";
  payLevel?: string;
  monthlySalary?: number | null;
  balance: number;
  carriedOver: number;
  earned: number;
  designFees: number;
  paid: number;
  corrections: number;
  pieces: number;
  needsReview: number;
};

type Summary = { scope: Scope; lastPayday: string | null; rows: SummaryRow[]; totalOwed: number };

type Line = {
  _id: string;
  type: string;
  amount: number;
  work: string;
  orderCode: string;
  itemCode: string;
  stage: string;
  specs: Record<string, unknown> | null;
  method: string;
  note: string;
  needsReview: boolean;
  recordedBy: string | null;
  at: string;
  sinceLastPayday: boolean;
};

type PayLog = Omit<SummaryRow, "_id" | "name" | "phone" | "active"> & {
  payee: Pick<SummaryRow, "_id" | "name" | "phone" | "active" | "role" | "payType" | "payLevel" | "monthlySalary"> & { notes?: string };
  lastPayday: string | null;
  lines: Line[];
};

/** Birr with santim only when there are some: 1,250 ETB / 66.67 ETB. */
export function birr(n: number) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  const s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return `${v < 0 ? "−" : ""}${s} ETB`;
}

const LINE_LABELS: Record<string, string> = {
  earning: "Work",
  design_fee_in: "Design fee",
  design_fee_out: "Design fee (to designer)",
  redone: "Redone",
  salary: "Salary",
  payment: "Paid",
  advance: "Advance",
  correction: "Correction"
};

const WORK_LABELS: Record<string, string> = {
  design: "Design",
  embroidery: "Embroidery",
  sewing: "Sewing",
  offsite: "Off-site"
};

export function PayrollPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Scope | "prices") || "staff";
  return (
    <div className="space-y-6">
      <PageHeader
        title="Payroll"
        description="Workers are paid from the scans: every paid step scanned out goes into the worker's pay log at the price of the day the order was taken."
      />
      <Tabs
        options={[
          { id: "staff", label: "Workers" },
          { id: "offsite", label: "Off-site makers" },
          { id: "prices", label: "Price lists" }
        ]}
        value={tab}
        onChange={(v) => setParams(v === "staff" ? {} : { tab: v })}
      />
      {tab === "prices" ? <PriceListsPanel /> : <SummaryPanel key={tab} scope={tab} />}
    </div>
  );
}

function SummaryPanel({ scope }: { scope: Scope }) {
  const [data, setData] = useState<Summary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);

  const load = useCallback(() => {
    apiJson<Summary>(`/api/payroll/summary?scope=${scope}`)
      .then(setData)
      .catch((e) => setErr(describeApiError(e, "Could not load payroll")));
  }, [scope]);
  useEffect(load, [load]);

  async function payday() {
    if (!window.confirm("Close this week? Everything still owed carries over to the next week.")) return;
    setClosing(true);
    try {
      await apiJson("/api/payroll/payday", { method: "POST", body: JSON.stringify({ scope }) });
      load();
    } catch (e) {
      setErr(describeApiError(e, "Could not close the week"));
    } finally {
      setClosing(false);
    }
  }

  if (err) return <ErrorState message={err} />;
  if (!data) return <Skeleton className="h-40" />;
  const owed = data.rows.filter((r) => r.balance > 0);
  const base = scope === "staff" ? "/payroll/staff" : "/payroll/makers";
  return (
    <div className="space-y-4">
      <div className="ui-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <p className="ui-label">To pay now</p>
          <p className="text-2xl font-semibold tabular text-ink">{birr(data.totalOwed)}</p>
          <p className="text-xs text-ink-muted">
            {owed.length} {scope === "staff" ? (owed.length === 1 ? "worker" : "workers") : owed.length === 1 ? "maker" : "makers"} owed ·{" "}
            {data.lastPayday ? `this week since ${formatDate(data.lastPayday, true)}` : "no payday yet"}
          </p>
        </div>
        <Button type="button" variant="secondary" disabled={closing} onClick={() => void payday()}>
          {closing ? "Closing…" : "Payday: close this week"}
        </Button>
      </div>
      {scope === "offsite" && <MakersManager onChange={load} />}
      {data.rows.length === 0 ? (
        <EmptyState
          title={scope === "staff" ? "No workers yet" : "No registered makers yet"}
          body={
            scope === "staff"
              ? "Add workers on the Staff page."
              : "Register a maker here or when sending a garment off-site; only registered makers have a pay log."
          }
        />
      ) : (
        <div className="overflow-x-auto border border-line bg-surface">
          <table className="ui-table w-full min-w-[640px] text-sm">
            <thead className="border-b border-line">
              <tr>
                <th>{scope === "staff" ? "Worker" : "Maker"}</th>
                <th className="text-right">Carried over</th>
                <th className="text-right">This week</th>
                <th className="text-right">Paid</th>
                <th className="text-right">Owed now</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.rows.map((r) => (
                <tr key={r._id} className={clsx(!r.active && "opacity-60")}>
                  <td>
                    <Link to={`${base}/${r._id}`} className="font-semibold text-ink hover:underline">
                      {r.name}
                    </Link>
                    <p className="text-xs text-ink-muted">
                      {scope === "staff"
                        ? r.payType === "salary"
                          ? `Monthly salary${r.monthlySalary ? ` ${birr(r.monthlySalary)}` : ""}`
                          : `Per piece${r.payLevel ? ` · level ${r.payLevel}` : " · no level set"}`
                        : r.phone}
                      {r.pieces ? ` · ${r.pieces} ${r.pieces === 1 ? "piece" : "pieces"}` : ""}
                    </p>
                    {r.needsReview > 0 && (
                      <span className="mt-1 inline-block">
                        <Badge tone="warn">{r.needsReview} to check</Badge>
                      </span>
                    )}
                  </td>
                  <td className="text-right tabular text-ink-muted">{birr(r.carriedOver)}</td>
                  <td className="text-right tabular">
                    {birr(r.earned + r.designFees + r.corrections)}
                    {r.designFees ? <p className="text-xs text-ink-muted">incl. {birr(r.designFees)} design fees</p> : null}
                  </td>
                  <td className="text-right tabular text-ink-muted">{birr(r.paid)}</td>
                  <td className={clsx("text-right font-semibold tabular", r.balance < 0 ? "text-red-700" : "text-ink")}>
                    {birr(r.balance)}
                    {r.balance < 0 && <p className="text-xs font-normal">owes the shop</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function MakersManager({ onChange }: { onChange: () => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [err, setErr] = useState<string | null>(null);
  async function add(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await apiJson("/api/off-site/makers", { method: "POST", body: JSON.stringify({ name: name.trim(), phone: phone.trim() }) });
      setName("");
      setPhone("");
      onChange();
    } catch (e2) {
      setErr(describeApiError(e2, "Could not add the maker"));
    }
  }
  return (
    <form onSubmit={add} className="ui-card flex flex-wrap items-end gap-2 p-4">
      <label className="min-w-[10rem] flex-1">
        <span className="ui-label">New maker</span>
        <input className="ui-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
      </label>
      <label className="min-w-[8rem]">
        <span className="ui-label">Phone</span>
        <input className="ui-input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <Button type="submit" disabled={!name.trim()}>
        Register maker
      </Button>
      {err && <p className="w-full text-sm text-red-700">{err}</p>}
    </form>
  );
}

/** One worker's (or maker's) pay log. */
export function PayLogPage({ kind }: { kind: "staff" | "makers" }) {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<PayLog | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const path = `/api/payroll/${kind}/${id}`;

  const load = useCallback(() => {
    apiJson<PayLog>(path)
      .then(setData)
      .catch((e) => setErr(describeApiError(e, "Could not load the pay log")));
  }, [path]);
  useEffect(load, [load]);

  if (err) return <ErrorState message={err} />;
  if (!data) return <Skeleton className="h-60" />;
  const recent = data.lines.filter((l) => l.sinceLastPayday);
  const older = data.lines.filter((l) => !l.sinceLastPayday);
  return (
    <div className="space-y-6">
      <PageHeader
        title={data.payee.name}
        description={kind === "staff" ? "Pay log" : "Off-site maker · pay log"}
        actions={
          <Button type="button" variant="ghost" onClick={() => navigate(kind === "staff" ? "/payroll" : "/payroll?tab=offsite")}>
            ← Payroll
          </Button>
        }
      />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Owed now" value={birr(data.balance)} strong tone={data.balance < 0 ? "bad" : undefined} />
        <Stat label="Carried over" value={birr(data.carriedOver)} />
        <Stat label="This week" value={birr(data.earned + data.designFees + data.corrections)} />
        <Stat label="Paid this week" value={birr(data.paid)} />
      </div>
      {kind === "staff" && <PaySettings log={data} onSaved={setData} />}
      <AddLine kind={kind} log={data} onSaved={setData} />
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-ink">
          This week {data.lastPayday && <span className="font-normal text-ink-muted">· since {formatDate(data.lastPayday, true)}</span>}
        </h2>
        <Lines lines={recent} empty="Nothing yet this week." />
      </section>
      {older.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-ink">Earlier</h2>
          <Lines lines={older} empty="" />
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: "bad" }) {
  return (
    <div className="ui-card p-3">
      <p className="ui-label">{label}</p>
      <p className={clsx("tabular", strong ? "text-xl font-semibold" : "text-base", tone === "bad" ? "text-red-700" : "text-ink")}>{value}</p>
    </div>
  );
}

function lineTitle(l: Line) {
  if (l.type === "earning") return WORK_LABELS[l.work] || "Work";
  return LINE_LABELS[l.type] || l.type;
}

function specText(l: Line) {
  const s = l.specs || {};
  const bits: string[] = [];
  if (s.embroideryType) bits.push(String(s.embroideryType).replaceAll("_", " "));
  if (s.widthCm) bits.push(`${s.widthCm} cm`);
  if (s.density && l.work === "embroidery") bits.push(String(s.density));
  if (s.payLevel) bits.push(`level ${s.payLevel}`);
  if (s.sizeGroup === "kids") bits.push("kids");
  if (Number(s.quantity) > 1) bits.push(`× ${s.quantity}`);
  return bits.join(" · ");
}

function Lines({ lines, empty }: { lines: Line[]; empty: string }) {
  if (!lines.length) return empty ? <p className="text-sm text-ink-muted">{empty}</p> : null;
  return (
    <ul className="divide-y divide-line border border-line bg-surface">
      {lines.map((l) => (
        <li key={l._id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">
              {lineTitle(l)}
              {l.itemCode && <span className="ml-2 font-mono text-xs font-normal text-ink-muted">{l.itemCode}</span>}
              {l.needsReview && (
                <span className="ml-2">
                  <Badge tone="warn">check</Badge>
                </span>
              )}
            </p>
            <p className="text-xs text-ink-muted">
              {formatDate(l.at, true)}
              {l.stage && l.type !== "design_fee_out" ? ` · ${stageLabel(l.stage)}` : ""}
              {specText(l) ? ` · ${specText(l)}` : ""}
              {l.method ? ` · ${l.method.replace("_", " ")}` : ""}
              {l.recordedBy ? ` · by ${l.recordedBy}` : ""}
            </p>
            {l.note && <p className="text-xs text-ink">{l.note}</p>}
          </div>
          <p className={clsx("font-semibold tabular", l.amount < 0 ? "text-red-700" : "text-ink")}>
            {l.amount > 0 ? "+" : ""}
            {birr(l.amount)}
          </p>
        </li>
      ))}
    </ul>
  );
}

function PaySettings({ log, onSaved }: { log: PayLog; onSaved: (l: PayLog) => void }) {
  const p = log.payee;
  const [payType, setPayType] = useState(p.payType || "piece");
  const [payLevel, setPayLevel] = useState(p.payLevel || "");
  const [salary, setSalary] = useState(p.monthlySalary != null ? String(p.monthlySalary) : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const dirty = payType !== (p.payType || "piece") || payLevel !== (p.payLevel || "") || salary !== (p.monthlySalary != null ? String(p.monthlySalary) : "");
  async function save() {
    setBusy(true);
    setErr(null);
    try {
      onSaved(
        await apiJson<PayLog>(`/api/payroll/staff/${p._id}/settings`, {
          method: "PATCH",
          body: JSON.stringify({ payType, payLevel, monthlySalary: salary.trim() === "" ? null : Number(salary) })
        })
      );
    } catch (e) {
      setErr(describeApiError(e, "Could not save"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="ui-card flex flex-wrap items-end gap-3 p-4">
      <label>
        <span className="ui-label">Paid</span>
        <select className="ui-input" value={payType} onChange={(e) => setPayType(e.target.value as "piece" | "salary")}>
          <option value="piece">Per piece (from the scans)</option>
          <option value="salary">Monthly salary</option>
        </select>
      </label>
      {payType === "piece" ? (
        <label>
          <span className="ui-label">Sewing pay level</span>
          <select className="ui-input" value={payLevel} onChange={(e) => setPayLevel(e.target.value)}>
            <option value="">Not set</option>
            <option value="A">A</option>
            <option value="B">B</option>
            <option value="C">C</option>
          </select>
        </label>
      ) : (
        <label>
          <span className="ui-label">Monthly salary (ETB)</span>
          <input className="ui-input" type="number" min={0} inputMode="decimal" value={salary} onChange={(e) => setSalary(e.target.value)} />
        </label>
      )}
      <Button type="button" variant="secondary" disabled={!dirty || busy} onClick={() => void save()}>
        {busy ? "Saving…" : "Save"}
      </Button>
      {err && <p className="w-full text-sm text-red-700">{err}</p>}
    </section>
  );
}

const ADD_TYPES = [
  { id: "payment", label: "Paid", hint: "Money handed to them" },
  { id: "advance", label: "Advance", hint: "Paid before payday" },
  { id: "salary", label: "Month's salary", hint: "Adds the salary owed for a month" },
  { id: "correction", label: "Correction", hint: "+ or − with a reason" }
] as const;

function AddLine({ kind, log, onSaved }: { kind: "staff" | "makers"; log: PayLog; onSaved: (l: PayLog) => void }) {
  const salaried = kind === "staff" && log.payee.payType === "salary";
  const types = ADD_TYPES.filter((t) => t.id !== "salary" || salaried);
  const [type, setType] = useState<(typeof ADD_TYPES)[number]["id"]>("payment");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [note, setNote] = useState("");
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const owed = Math.max(0, log.balance);

  useEffect(() => {
    if (type === "salary" && log.payee.monthlySalary) setAmount(String(log.payee.monthlySalary));
  }, [type, log.payee.monthlySalary]);

  const preview = useMemo(() => {
    const v = Number(amount) || 0;
    const signed = type === "payment" || type === "advance" ? -Math.abs(v) : v;
    return log.balance + signed;
  }, [amount, type, log.balance]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const fresh = await apiJson<PayLog>(`/api/payroll/${kind}/${log.payee._id}/lines`, {
        method: "POST",
        body: JSON.stringify({ type, amount: Number(amount), method, note, month: type === "salary" ? month : undefined })
      });
      onSaved(fresh);
      setAmount("");
      setNote("");
    } catch (e2) {
      setErr(describeApiError(e2, "Could not save"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="ui-card space-y-3 p-4">
      <div className="flex flex-wrap gap-1.5">
        {types.map((t) => (
          <button
            key={t.id}
            type="button"
            title={t.hint}
            aria-pressed={type === t.id}
            onClick={() => setType(t.id)}
            className={clsx(
              "min-h-11 rounded-control px-3 py-1.5 text-sm font-medium",
              type === t.id ? "bg-accent text-white" : "bg-canvas text-ink-muted hover:text-ink"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="w-36">
          <span className="ui-label">Amount (ETB)</span>
          <input
            className="ui-input"
            type="number"
            inputMode="decimal"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={type === "correction" ? "e.g. −200" : ""}
            required
          />
        </label>
        {type === "payment" && owed > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setAmount(String(owed))}>
            All owed ({birr(owed)})
          </Button>
        )}
        {(type === "payment" || type === "advance") && (
          <label>
            <span className="ui-label">How</span>
            <select className="ui-input" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="cash">Cash</option>
              <option value="bank">Bank</option>
              <option value="telebirr">Telebirr</option>
              <option value="cbe_birr">CBE Birr</option>
              <option value="other">Other</option>
            </select>
          </label>
        )}
        {type === "salary" && (
          <label>
            <span className="ui-label">Month</span>
            <input className="ui-input" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </label>
        )}
        <label className="min-w-[12rem] flex-1">
          <span className="ui-label">{type === "correction" ? "Reason (required)" : "Note"}</span>
          <input className="ui-input" value={note} onChange={(e) => setNote(e.target.value)} required={type === "correction"} />
        </label>
        <Button type="submit" disabled={busy || !amount}>
          {busy ? "Saving…" : "Add to log"}
        </Button>
      </div>
      {amount && <p className="text-xs text-ink-muted">Owed after this: {birr(preview)}</p>}
      {err && <p className="text-sm text-red-700">{err}</p>}
    </form>
  );
}
