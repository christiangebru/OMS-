import { Select } from "@/components/ui/Select";
import { MonthField } from "@/components/ui/DateField";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useChanged } from "@/hooks/useChanged";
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
 * owed, pays everybody in one pay run, and fixes mistakes with correction lines.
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
  salaryAdded?: boolean;
  balance: number;
  carriedOver: number;
  earned: number;
  designFees: number;
  paid: number;
  corrections: number;
  pieces: number;
  waiting: number;
  needsReview: number;
};

type Summary = {
  scope: Scope;
  lastPayday: string | null;
  rows: SummaryRow[];
  totalOwed: number;
  salaryMonth: string;
  waiting: { count: number; reasons: Array<{ note: string; count: number }> };
};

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
  waiting: boolean;
  recordedBy: string | null;
  at: string;
  sinceLastPayday: boolean;
};

type PayLog = Omit<SummaryRow, "_id" | "name" | "phone" | "active"> & {
  payee: Pick<SummaryRow, "_id" | "name" | "phone" | "active" | "role" | "payType" | "payLevel" | "monthlySalary"> & { notes?: string };
  lastPayday: string | null;
  lines: Line[];
  caughtUp?: { fixed: number; added: number };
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
  price_added: "Price added",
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

const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleString("en-US", { month: "long" });
const newRunKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `run-${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function PayrollPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Scope | "prices") || "staff";
  const go = (v: string) => setParams(v === "staff" ? {} : { tab: v });
  return (
    <div className="space-y-5">
      <PageHeader title="Payroll" hint="What each worker is owed, worked out from the scans. Nothing to type except the payment." />
      <Tabs
        options={[
          { id: "staff", label: "Workers" },
          { id: "offsite", label: "Off-site makers" },
          { id: "prices", label: "Prices" }
        ]}
        value={tab}
        onChange={go}
      />
      {tab === "prices" ? <PriceListsPanel /> : <SummaryPanel key={tab} scope={tab} onPrices={() => go("prices")} />}
    </div>
  );
}

function SummaryPanel({ scope, onPrices }: { scope: Scope; onPrices: () => void }) {
  const [data, setData] = useState<Summary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<"list" | "run">("list");

  const load = useCallback(() => {
    apiJson<Summary>(`/api/payroll/summary?scope=${scope}`)
      .then((d) => {
        setData(d);
        setErr("");
      })
      .catch((e) => setErr(describeApiError(e, "Could not load payroll")));
  }, [scope]);
  useEffect(load, [load]);
  useChanged(load);

  if (err) return <ErrorState message={err} />;
  if (!data) return <Skeleton className="h-40" />;

  if (mode === "run") {
    return (
      <PayRun
        data={data}
        onClose={() => {
          setMode("list");
          load();
        }}
      />
    );
  }

  const base = scope === "staff" ? "/payroll/staff" : "/payroll/makers";
  const owedRows = data.rows.filter((r) => r.balance > 0);
  const salaryDue = data.rows.filter((r) => r.payType === "salary" && r.monthlySalary && !r.salaryAdded);
  const busy = (r: SummaryRow) => r.balance !== 0 || r.earned !== 0 || r.paid !== 0 || r.waiting > 0 || r.needsReview > 0;
  const active = data.rows.filter(busy);
  const idle = data.rows.filter((r) => !busy(r));
  const canRun = owedRows.length > 0 || salaryDue.length > 0;

  return (
    <div className="space-y-4">
      {data.waiting.count > 0 && (
        <div className="space-y-2 rounded-control border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950" role="status">
          <p className="font-semibold">
            {data.waiting.count} {data.waiting.count === 1 ? "piece is" : "pieces are"} waiting for a price
          </p>
          <ul className="list-disc pl-5">
            {data.waiting.reasons.map((r) => (
              <li key={r.note}>
                {r.note} <span className="text-amber-800">× {r.count}</span>
              </li>
            ))}
          </ul>
          <p>Set the price (or the worker's level below) and these are paid by themselves. Nothing to redo.</p>
          <Button type="button" variant="secondary" onClick={onPrices}>
            Set prices
          </Button>
        </div>
      )}

      <div className="ui-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <p className="ui-label">Owed now</p>
          <p className="text-3xl font-semibold tabular text-ink">{birr(data.totalOwed)}</p>
          <p className="text-sm text-ink-muted">
            {owedRows.length === 0 ? "Nobody is owed anything" : `${owedRows.length} ${owedRows.length === 1 ? "person" : "people"}`}
            {data.lastPayday ? ` · last pay run ${formatDate(data.lastPayday)}` : " · no pay run yet"}
          </p>
        </div>
        <Button type="button" size="lg" disabled={!canRun} onClick={() => setMode("run")}>
          Pay everyone
        </Button>
      </div>

      {scope === "offsite" && <MakersManager onChange={load} />}

      {data.rows.length === 0 ? (
        <EmptyState
          title={scope === "staff" ? "No workers yet" : "No registered makers yet"}
          body={
            scope === "staff"
              ? "Add workers on the Staff page."
              : "Register a maker above, or when sending a garment off-site. Only registered makers have a pay log."
          }
        />
      ) : (
        <>
          <ul className="overflow-hidden divide-y divide-line rounded-2xl border border-line bg-surface">
            {active.map((r) => (
              <PersonRow key={r._id} r={r} base={base} scope={scope} onChanged={load} />
            ))}
            {active.length === 0 && <li className="px-4 py-3 text-sm text-ink-muted">No pay yet this week.</li>}
          </ul>
          {idle.length > 0 && (
            <details className="rounded-2xl border border-line bg-surface">
              <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-medium text-ink-muted">
                No pay yet ({idle.length}) · set their level here before their first piece
              </summary>
              <ul className="divide-y divide-line border-t border-line">
                {idle.map((r) => (
                  <PersonRow key={r._id} r={r} base={base} scope={scope} onChanged={load} />
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}

function PersonRow({ r, base, scope, onChanged }: { r: SummaryRow; base: string; scope: Scope; onChanged: () => void }) {
  const [saving, setSaving] = useState(false);
  async function setLevel(level: string) {
    setSaving(true);
    try {
      await apiJson(`/api/payroll/staff/${r._id}/settings`, { method: "PATCH", body: JSON.stringify({ payLevel: level }) });
      onChanged();
    } finally {
      setSaving(false);
    }
  }
  const piece = scope === "staff" && r.payType !== "salary";
  const bits = [
    r.earned + r.designFees + r.corrections ? `+${birr(r.earned + r.designFees + r.corrections)} this week` : "",
    r.paid ? `${birr(-r.paid)} paid` : "",
    r.carriedOver ? `${birr(r.carriedOver)} from before` : "",
    r.pieces ? `${r.pieces} ${r.pieces === 1 ? "piece" : "pieces"}` : ""
  ].filter(Boolean);
  return (
    <li className={clsx("flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3", !r.active && "opacity-60")}>
      <Link to={`${base}/${r._id}`} className="min-w-0 flex-1 basis-48 py-1">
        <span className="block text-base font-semibold text-ink">{r.name}</span>
        <span className="block text-xs text-ink-muted">
          {scope === "staff" && r.payType === "salary" ? `Monthly salary${r.monthlySalary ? ` ${birr(r.monthlySalary)}` : ""}` : bits.join(" · ") || r.phone || "No pay yet"}
        </span>
        {(r.waiting > 0 || r.needsReview > 0) && (
          <span className="mt-1 flex flex-wrap gap-1">
            {r.waiting > 0 && <Badge tone="warn">{r.waiting} waiting for a price</Badge>}
            {r.needsReview > 0 && <Badge tone="neutral">{r.needsReview} to look at</Badge>}
          </span>
        )}
      </Link>
      {piece && (
        <label className="flex items-center gap-1.5 text-xs text-ink-muted">
          Level
          <Select
            aria-label={`Sewing pay level for ${r.name}`}
            className={clsx(
              "min-h-11 rounded-control border bg-surface px-2 text-sm text-ink",
              r.payLevel ? "border-line" : "border-amber-400 bg-amber-50"
            )}
            value={r.payLevel || ""}
            disabled={saving}
            onChange={(e) => void setLevel(e.target.value)}
          >
            <option value="">Not set</option>
            <option value="A">A</option>
            <option value="B">B</option>
            <option value="C">C</option>
          </Select>
        </label>
      )}
      <Link to={`${base}/${r._id}`} className="min-w-[6.5rem] py-1 text-right">
        <span className={clsx("block text-lg font-semibold tabular", r.balance < 0 ? "text-red-700" : r.balance === 0 ? "text-ink-faint" : "text-ink")}>
          {birr(r.balance)}
        </span>
        <span className="block text-xs text-ink-muted">{r.balance < 0 ? "owes the shop" : "owed"}</span>
      </Link>
    </li>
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
    <details className="ui-card">
      <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-medium text-accent">+ Register a maker</summary>
      <form onSubmit={add} className="flex flex-wrap items-end gap-2 border-t border-line p-4">
        <label className="min-w-[10rem] flex-1">
          <span className="ui-label block">Name</span>
          <input className="ui-input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="min-w-[8rem]">
          <span className="ui-label block">Phone</span>
          <input className="ui-input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <Button type="submit" disabled={!name.trim()}>
          Register
        </Button>
        {err && <p className="w-full text-sm text-red-700">{err}</p>}
      </form>
    </details>
  );
}

/**
 * The pay run: everyone who is owed, amounts filled in, one button. Fit the amounts
 * to the cash you have, tick off who to skip, confirm once. Replaces visiting each
 * person's page and typing the same thing again and again.
 */
function PayRun({ data, onClose }: { data: Summary; onClose: () => void }) {
  const scope = data.scope;
  const runKey = useRef(newRunKey());
  const month = data.salaryMonth;
  const rows = useMemo(
    () => data.rows.filter((r) => r.balance > 0 || (r.payType === "salary" && r.monthlySalary && !r.salaryAdded)),
    [data.rows]
  );
  const [skip, setSkip] = useState<Record<string, boolean>>({});
  const [salary, setSalary] = useState<Record<string, boolean>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [method, setMethod] = useState("cash");
  const [cash, setCash] = useState("");
  const [step, setStep] = useState<"edit" | "confirm" | "done">("edit");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ paid: number; total: number } | null>(null);

  const owed = (r: SummaryRow) => r.balance + (salary[r._id] ? r.monthlySalary || 0 : 0);
  const amountOf = (r: SummaryRow) => {
    if (skip[r._id]) return 0;
    const t = typed[r._id];
    return t !== undefined ? Number(t) || 0 : Math.max(0, owed(r));
  };
  const chosen = rows.filter((r) => amountOf(r) > 0 || (salary[r._id] && !skip[r._id]));
  const total = Math.round(rows.reduce((s, r) => s + amountOf(r), 0) * 100) / 100;
  const people = rows.filter((r) => amountOf(r) > 0).length;
  const fullTotal = rows.reduce((s, r) => s + (skip[r._id] ? 0 : Math.max(0, owed(r))), 0);

  /** Cash on hand: pay as many people in full as possible (smallest first), the rest gets what is left. */
  function fit(value: string) {
    setCash(value);
    const have = Number(value);
    if (!have) {
      setTyped({});
      return;
    }
    let left = have;
    const next: Record<string, string> = {};
    for (const r of [...rows].filter((x) => !skip[x._id]).sort((a, b) => owed(a) - owed(b))) {
      const give = Math.max(0, Math.min(left, owed(r)));
      next[r._id] = String(Math.floor(give));
      left -= Math.floor(give);
    }
    setTyped(next);
  }

  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      const res = await apiJson<{ paid: number; total: number }>("/api/payroll/payday", {
        method: "POST",
        body: JSON.stringify({
          scope,
          method,
          runKey: runKey.current,
          items: rows
            .filter((r) => !skip[r._id])
            .map((r) => ({ id: r._id, amount: amountOf(r), salaryMonth: salary[r._id] ? month : undefined }))
            .filter((i) => i.amount > 0 || i.salaryMonth)
        })
      });
      setResult(res);
      setStep("done");
    } catch (e) {
      setErr(describeApiError(e, "Could not record the pay run"));
      setStep("edit");
    } finally {
      setBusy(false);
    }
  }

  function summaryText() {
    return rows
      .filter((r) => !skip[r._id] && (amountOf(r) > 0 || salary[r._id]))
      .map((r) => {
        const left = Math.round((owed(r) - amountOf(r)) * 100) / 100;
        return `${r.name}: paid ${birr(amountOf(r))}${left > 0 ? `, still owed ${birr(left)}` : ""}`;
      })
      .join("\n");
  }

  if (step === "done" && result) {
    return (
      <div className="ui-card space-y-4 p-5">
        <div>
          <p className="text-xl font-semibold text-ink">Done. {result.paid} paid, {birr(result.total)} in total.</p>
          <p className="max-sm:hidden text-sm text-ink-muted">The week is closed. Whatever is still owed carries over to next time.</p>
        </div>
        <pre className="whitespace-pre-wrap rounded-control bg-canvas p-3 font-mono text-sm text-ink">{summaryText()}</pre>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => void navigator.clipboard?.writeText(summaryText())}>
            Copy summary to send
          </Button>
          <Button type="button" onClick={onClose}>
            Back to payroll
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-28">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink">Pay run</h2>
        <Button type="button" variant="ghost" onClick={onClose}>
          ← Cancel
        </Button>
      </div>

      <div className="ui-card flex flex-wrap items-end gap-3 p-4">
        <label>
          <span className="ui-label block">Cash I have (optional)</span>
          <input
            className="ui-input w-44"
            type="number"
            inputMode="decimal"
            min={0}
            value={cash}
            onChange={(e) => fit(e.target.value)}
            placeholder={`All: ${Math.round(fullTotal).toLocaleString("en-US")}`}
          />
        </label>
        <label>
          <span className="ui-label block">Paying by</span>
          <Select className="ui-input" value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="cash" data-icon="payroll">Cash</option>
            <option value="bank" data-icon="bank">Bank</option>
            <option value="telebirr" data-icon="phone">Telebirr</option>
            <option value="cbe_birr" data-icon="phone">CBE Birr</option>
            <option value="other" data-icon="owed">Other</option>
          </Select>
        </label>
        {Number(cash) > 0 && (
          <p className="text-sm text-ink-muted">
            {Number(cash) >= fullTotal ? "Enough to pay everyone in full." : `Short by ${birr(fullTotal - Number(cash))}: the rest carries over.`}
          </p>
        )}
      </div>

      {rows.length === 0 ? (
        <EmptyState title="Nobody to pay" body="Nobody is owed anything right now." />
      ) : (
        <ul className="overflow-hidden divide-y divide-line rounded-2xl border border-line bg-surface">
          {rows.map((r) => {
            const o = owed(r);
            const amount = amountOf(r);
            const off = Boolean(skip[r._id]);
            const canSalary = scope === "staff" && r.payType === "salary" && r.monthlySalary && !r.salaryAdded;
            return (
              <li key={r._id} className={clsx("flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3", off && "opacity-50")}>
                <label className="flex min-h-11 min-w-0 flex-1 basis-48 cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-[#3e5c48]"
                    checked={!off}
                    onChange={(e) => setSkip((s) => ({ ...s, [r._id]: !e.target.checked }))}
                    aria-label={`Pay ${r.name}`}
                  />
                  <span className="min-w-0">
                    <span className="block text-base font-semibold text-ink">{r.name}</span>
                    <span className="block text-xs text-ink-muted">owed {birr(Math.max(0, o))}</span>
                  </span>
                </label>
                {canSalary ? (
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-ink">
                    <input
                      type="checkbox"
                      className="h-5 w-5 accent-[#3e5c48]"
                      checked={Boolean(salary[r._id])}
                      onChange={(e) => {
                        setSalary((s) => ({ ...s, [r._id]: e.target.checked }));
                        setTyped((t) => {
                          const { [r._id]: _drop, ...rest } = t;
                          return rest;
                        });
                      }}
                    />
                    Add {monthName(month)} salary ({birr(r.monthlySalary || 0)})
                  </label>
                ) : null}
                <div className="text-right">
                  <input
                    aria-label={`Amount for ${r.name}`}
                    className="min-h-11 w-32 rounded-control border border-line bg-surface px-3 text-right text-base font-semibold tabular focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:bg-canvas"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    disabled={off}
                    value={off ? "" : typed[r._id] ?? String(Math.max(0, o))}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setTyped((t) => ({ ...t, [r._id]: e.target.value }))}
                  />
                  {!off && amount > Math.max(0, o) && <p className="mt-1 text-xs text-amber-800">More than owed</p>}
                  {!off && amount > 0 && amount < o && <p className="mt-1 text-xs text-ink-muted">{birr(o - amount)} carries over</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="fixed inset-x-0 bottom-16 z-20 border-t border-line glass-bar px-4 py-3 lg:bottom-0 lg:left-[232px]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
          {step === "confirm" ? (
            <>
              <p className="min-w-0 flex-1 text-sm text-ink">
                Record <b>{birr(total)}</b> paid to {people} {people === 1 ? "person" : "people"} ({method.replace("_", " ")}) and close the week? A mistake
                can be fixed afterwards with a correction.
              </p>
              <Button type="button" variant="secondary" onClick={() => setStep("edit")} disabled={busy}>
                Back
              </Button>
              <Button type="button" onClick={() => void submit()} disabled={busy}>
                {busy ? "Recording…" : "Yes, record it"}
              </Button>
            </>
          ) : (
            <>
              <p className="min-w-0 flex-1 text-sm">
                {err ? <span className="text-red-700">{err}</span> : <span className="text-ink">Total <b className="tabular">{birr(total)}</b> to {people} {people === 1 ? "person" : "people"}</span>}
              </p>
              <Button type="button" disabled={(people === 0 && chosen.length === 0) || busy} onClick={() => setStep("confirm")}>
                {people ? `Pay ${people} ${people === 1 ? "person" : "people"}` : "Close the week"}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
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
      .then((d) => {
        setData(d);
        setErr("");
      })
      .catch((e) => setErr(describeApiError(e, "Could not load the pay log")));
  }, [path]);
  useEffect(load, [load]);
  useChanged(load);

  if (err) return <ErrorState message={err} />;
  if (!data) return <Skeleton className="h-60" />;
  const recent = data.lines.filter((l) => l.sinceLastPayday);
  const older = data.lines.filter((l) => !l.sinceLastPayday);
  const week = data.earned + data.designFees + data.corrections;
  return (
    <div className="space-y-5">
      <PageHeader
        title={data.payee.name}
        description={kind === "staff" ? "Pay log" : "Off-site maker · pay log"}
        actions={
          <Button type="button" variant="ghost" onClick={() => navigate(kind === "staff" ? "/payroll" : "/payroll?tab=offsite")}>
            ← Payroll
          </Button>
        }
      />

      <div className="ui-card space-y-4 p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="ui-label">{data.balance < 0 ? "Owes the shop" : "Owed now"}</p>
            <p className={clsx("text-3xl font-semibold tabular", data.balance < 0 ? "text-red-700" : "text-ink")}>{birr(Math.abs(data.balance))}</p>
          </div>
          <p className="text-sm text-ink-muted">
            {data.carriedOver ? `${birr(data.carriedOver)} from before · ` : ""}
            {birr(week)} this week · {birr(-data.paid)} paid
          </p>
        </div>
        {data.waiting > 0 && (
          <p className="rounded-control bg-amber-50 p-3 text-sm text-amber-950">
            {data.waiting} {data.waiting === 1 ? "piece is" : "pieces are"} waiting for a price. It is added by itself once the price (or the sewing level) is set.{" "}
            <Link to="/payroll?tab=prices" className="font-medium underline">
              Set prices
            </Link>
          </p>
        )}
        <AddLine kind={kind} log={data} onSaved={setData} />
      </div>

      {kind === "staff" && <PaySettings log={data} onSaved={setData} />}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-ink">
          This week {data.lastPayday && <span className="font-normal text-ink-muted">· since {formatDate(data.lastPayday, true)}</span>}
        </h2>
        <Lines lines={recent} empty="Nothing yet this week." />
      </section>
      {older.length > 0 && (
        <details className="space-y-2" open={recent.length === 0}>
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-ink">Earlier ({older.length})</summary>
          <Lines lines={older} empty="" />
        </details>
      )}
    </div>
  );
}

function lineTitle(l: Line) {
  if (l.type === "earning") return WORK_LABELS[l.work] || "Work";
  if (l.type === "price_added") return `${WORK_LABELS[l.work] || "Work"} · price added`;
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
    <ul className="overflow-hidden divide-y divide-line rounded-2xl border border-line bg-surface">
      {lines.map((l) => (
        <li key={l._id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">
              {lineTitle(l)}
              {l.itemCode && <span className="ml-2 font-mono text-xs font-normal text-ink-muted">{l.itemCode}</span>}
              {l.waiting ? (
                <span className="ml-2">
                  <Badge tone="warn">waiting for a price</Badge>
                </span>
              ) : l.needsReview && l.amount !== 0 ? (
                <span className="ml-2">
                  <Badge tone="neutral">look at</Badge>
                </span>
              ) : null}
            </p>
            <p className="text-xs text-ink-muted">
              {formatDate(l.at, true)}
              {l.stage && l.type !== "design_fee_out" ? ` · ${stageLabel(l.stage)}` : ""}
              {specText(l) ? ` · ${specText(l)}` : ""}
              {l.method ? ` · ${l.method.replace("_", " ")}` : ""}
              {l.recordedBy ? ` · by ${l.recordedBy}` : ""}
            </p>
            {l.note && !l.waiting && <p className="text-xs text-ink">{l.note}</p>}
            {l.waiting && <p className="text-xs text-amber-900">{l.note}</p>}
          </div>
          <p className={clsx("font-semibold tabular", l.amount < 0 ? "text-red-700" : l.waiting ? "text-ink-faint" : "text-ink")}>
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
  const [note, setNote] = useState<string | null>(null);
  const dirty = payType !== (p.payType || "piece") || payLevel !== (p.payLevel || "") || salary !== (p.monthlySalary != null ? String(p.monthlySalary) : "");
  async function save() {
    setBusy(true);
    setErr(null);
    try {
      const fresh = await apiJson<PayLog>(`/api/payroll/staff/${p._id}/settings`, {
        method: "PATCH",
        body: JSON.stringify({ payType, payLevel, monthlySalary: salary.trim() === "" ? null : Number(salary) })
      });
      setNote(fresh.caughtUp?.fixed ? `Saved. ${fresh.caughtUp.fixed} waiting ${fresh.caughtUp.fixed === 1 ? "piece" : "pieces"} paid: +${birr(fresh.caughtUp.added)}.` : "Saved.");
      onSaved(fresh);
    } catch (e) {
      setErr(describeApiError(e, "Could not save"));
    } finally {
      setBusy(false);
    }
  }
  const summary = p.payType === "salary" ? `Monthly salary${p.monthlySalary ? ` ${birr(p.monthlySalary)}` : ""}` : `Per piece · ${p.payLevel ? `level ${p.payLevel}` : "no sewing level yet"}`;
  return (
    <details className="ui-card" open={!p.payLevel && p.payType !== "salary"}>
      <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm">
        <span className="font-medium text-ink">How {p.name} is paid:</span> <span className="text-ink-muted">{summary}</span>
      </summary>
      <div className="flex flex-wrap items-end gap-3 border-t border-line p-4">
        <label>
          <span className="ui-label block">Paid</span>
          <Select className="ui-input" value={payType} onChange={(e) => setPayType(e.target.value as "piece" | "salary")}>
            <option value="piece">Per piece (from the scans)</option>
            <option value="salary">Monthly salary</option>
          </Select>
        </label>
        {payType === "piece" ? (
          <label>
            <span className="ui-label block">Sewing level</span>
            <Select className="ui-input" value={payLevel} onChange={(e) => setPayLevel(e.target.value)}>
              <option value="">Not set</option>
              <option value="A">A</option>
              <option value="B">B</option>
              <option value="C">C</option>
            </Select>
          </label>
        ) : (
          <label>
            <span className="ui-label block">Monthly salary (ETB)</span>
            <input className="ui-input" type="number" min={0} inputMode="decimal" value={salary} onChange={(e) => setSalary(e.target.value)} />
          </label>
        )}
        <Button type="button" variant="secondary" disabled={!dirty || busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Save"}
        </Button>
        {note && !dirty && <p className="w-full text-sm text-accent">{note}</p>}
        {err && <p className="w-full text-sm text-red-700">{err}</p>}
      </div>
    </details>
  );
}

const ADD_TYPES = [
  { id: "payment", label: "Paid", hint: "Money handed over" },
  { id: "advance", label: "Advance", hint: "Paid before the work is done" },
  { id: "salary", label: "Month's salary", hint: "Adds the salary owed for a month" },
  { id: "correction", label: "Correction", hint: "Add or take off, with a reason" }
] as const;

function AddLine({ kind, log, onSaved }: { kind: "staff" | "makers"; log: PayLog; onSaved: (l: PayLog) => void }) {
  const salaried = kind === "staff" && log.payee.payType === "salary";
  const types = ADD_TYPES.filter((t) => t.id !== "salary" || salaried);
  const [type, setType] = useState<(typeof ADD_TYPES)[number]["id"]>("payment");
  const [typed, setTyped] = useState<string | null>(null);
  const [method, setMethod] = useState("cash");
  const [note, setNote] = useState("");
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const owed = Math.max(0, log.balance);

  // Smart default: a payment starts at everything that is owed, a salary at the monthly salary.
  const suggested = type === "payment" ? (owed ? String(owed) : "") : type === "salary" && log.payee.monthlySalary ? String(log.payee.monthlySalary) : "";
  const amount = typed ?? suggested;
  const value = Number(amount) || 0;
  const signed = type === "payment" || type === "advance" ? -Math.abs(value) : value;
  const after = log.balance + signed;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const fresh = await apiJson<PayLog>(`/api/payroll/${kind}/${log.payee._id}/lines`, {
        method: "POST",
        body: JSON.stringify({ type, amount: value, method, note, month: type === "salary" ? month : undefined })
      });
      onSaved(fresh);
      setTyped(null);
      setNote("");
    } catch (e2) {
      setErr(describeApiError(e2, "Could not save"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 border-t border-line pt-4">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="What to record">
        {types.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            title={t.hint}
            aria-selected={type === t.id}
            onClick={() => {
              setType(t.id);
              setTyped(null);
            }}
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
        <label className="w-40">
          <span className="ui-label block">Amount (ETB)</span>
          <input
            className="ui-input"
            type="number"
            inputMode="decimal"
            step="0.01"
            value={amount}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={type === "correction" ? "e.g. −200" : ""}
            required
          />
        </label>
        {(type === "payment" || type === "advance") && (
          <label>
            <span className="ui-label block">How</span>
            <Select className="ui-input" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="cash" data-icon="payroll">Cash</option>
              <option value="bank" data-icon="bank">Bank</option>
              <option value="telebirr" data-icon="phone">Telebirr</option>
              <option value="cbe_birr" data-icon="phone">CBE Birr</option>
              <option value="other" data-icon="owed">Other</option>
            </Select>
          </label>
        )}
        {type === "salary" && (
          <label>
            <span className="ui-label block">Month</span>
            <MonthField className="ui-input" value={month} onChange={(e) => setMonth(e.target.value)} />
          </label>
        )}
        <label className="min-w-[12rem] flex-1">
          <span className="ui-label block">{type === "correction" ? "Reason (required)" : "Note (optional)"}</span>
          <input className="ui-input" value={note} onChange={(e) => setNote(e.target.value)} required={type === "correction"} />
        </label>
        <Button type="submit" disabled={busy || !value}>
          {busy ? "Saving…" : type === "payment" ? "Record payment" : "Add to log"}
        </Button>
      </div>
      {value > 0 && (
        <p className={clsx("text-sm", type === "payment" && value > owed ? "text-amber-800" : "text-ink-muted")}>
          {type === "payment" && value > owed ? "More than is owed: " : ""}
          {after < 0 ? `Afterwards ${log.payee.name} owes the shop ${birr(-after)}.` : `Owed afterwards: ${birr(after)}.`}
        </p>
      )}
      {err && <p className="text-sm text-red-700">{err}</p>}
    </form>
  );
}
