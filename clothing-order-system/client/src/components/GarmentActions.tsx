import { Select } from "@/components/ui/Select";
import { useEffect, useState } from "react";
import { apiJson, ApiError } from "@/lib/api";
import type { ScanDetails } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { stageLabel } from "@/lib/format";
import { t } from "@/lib/i18n";

const REDO_STAGES = ["SEWING_CUTTING", "DESIGN", "EMBROIDERY", "FINAL_SEWING", "FINISHING"];
type Workstations = { workstations: Array<{ stage: string; workers: Array<{ _id: string; name: string }> }> };

/** What can happen to a garment besides the next scan: back for alteration, or waiting for material. */
export function GarmentActions({ details, onChange }: { details: ScanDetails; onChange: (d: ScanDetails) => void }) {
  const item = details.item;
  const [open, setOpen] = useState<"" | "back" | "wait">("");
  const [stage, setStage] = useState("");
  const [staffId, setStaffId] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [stations, setStations] = useState<Workstations["workstations"]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (open === "back") apiJson<Workstations>("/api/production/workstations").then((r) => setStations(r.workstations)).catch(() => {});
  }, [open]);

  if (!item || item.itemKind === "part" || details.order.cancelled) return null;
  const stages = REDO_STAGES.filter((s) => (details.timing.stageSequence as string[] | undefined)?.includes(s));
  const workers = stations.find((w) => w.stage === stage)?.workers || [];
  const canSendBack = Boolean(details.timing.currentStage) && stages.length > 0;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setErr("");
    try {
      await fn();
      setOpen("");
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  const sendBack = () =>
    run(async () => {
      const r = await apiJson<{ scanDetails: ScanDetails }>(`/api/production/items/${item._id}/send-back`, {
        method: "POST",
        body: JSON.stringify({ stage, staffId, reason })
      });
      setReason("");
      onChange(r.scanDetails);
    });

  const setWaiting = (value: string) =>
    run(async () => {
      const r = await apiJson<{ waitingFor: string }>(`/api/order-items/${item._id}/waiting`, {
        method: "PATCH",
        body: JSON.stringify({ note: value })
      });
      setNote("");
      onChange({ ...details, item: { ...item, waitingFor: r.waitingFor } });
    });

  return (
    <section className="space-y-2">
      {item.alteration && <p className="rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-900">{item.alteration}</p>}
      {item.waitingFor && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span>
            {t("Waiting for")} {item.waitingFor}
          </span>
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void setWaiting("")}>
            {t("It arrived")}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {canSendBack && (
          <Button type="button" size="sm" variant="secondary" aria-expanded={open === "back"} onClick={() => setOpen(open === "back" ? "" : "back")}>
            {t("Needs alteration")}
          </Button>
        )}
        {!item.waitingFor && (
          <Button type="button" size="sm" variant="secondary" aria-expanded={open === "wait"} onClick={() => setOpen(open === "wait" ? "" : "wait")}>
            {t("Waiting for material")}
          </Button>
        )}
      </div>
      {open === "back" && (
        <div className="space-y-2 rounded-lg border border-line bg-surface p-3">
          <label className="block">
            <span className="ui-label">{t("Redo which step?")}</span>
            <Select className="ui-input" value={stage} onChange={(e) => { setStage(e.target.value); setStaffId(""); }}>
              <option value="">{t("Choose…")}</option>
              {stages.map((s) => (
                <option key={s} value={s}>
                  {stageLabel(s)}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="ui-label">{t("Who will do it?")}</span>
            <Select className="ui-input" value={staffId} disabled={!stage} onChange={(e) => setStaffId(e.target.value)}>
              <option value="">{t("Choose…")}</option>
              {workers.map((w) => (
                <option key={w._id} value={w._id}>
                  {w.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="ui-label">{t("What needs changing?")}</span>
            <input className="ui-input" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <Button type="button" disabled={busy || !stage || !staffId || !reason.trim()} onClick={() => void sendBack()}>
            {t("Send back")}
          </Button>
        </div>
      )}
      {open === "wait" && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-line bg-surface p-3">
          <label className="min-w-0 flex-1">
            <span className="ui-label">{t("Waiting for what?")}</span>
            <input className="ui-input" maxLength={80} placeholder="Shemma, tilet, thread…" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <Button type="button" disabled={busy || !note.trim()} onClick={() => void setWaiting(note)}>
            {t("Save")}
          </Button>
        </div>
      )}
      {err && <p className="text-sm text-red-700">{err}</p>}
    </section>
  );
}
