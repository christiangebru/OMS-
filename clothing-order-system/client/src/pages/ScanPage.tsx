import { useChanged } from "@/hooks/useChanged";
import { scanFailSound, scanOkSound } from "@/lib/sound";
import { t } from "@/lib/i18n";
import { GarmentActions } from "@/components/GarmentActions";
import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams, Link, useNavigate } from "react-router-dom";
import { apiJson, ApiError, describeApiError } from "@/lib/api";
import type { NextMove, ProductionStage, ScanDetails, Staff } from "@/lib/types";
import { useAuth } from "@/context/AuthContext";
import { isManagerRole, isFloorRole, canSee, canEditReadyMade } from "@/lib/roles";
import { stageLabel, shortOrderId, daysLabel, formatDate, formatMoney, labelBarcode } from "@/lib/format";
import { NavIcon } from "@/components/Layout/NavIcon";
import { Button } from "@/components/ui/Button";
import { ProductionTimeline } from "@/components/ProductionTimeline";
import { stageTone } from "@/lib/stageColors";
import { WorkerPlan } from "@/components/WorkerPlan";
import { PaymentForm } from "@/components/PaymentsPanel";
import { SpecSheet } from "@/components/SpecSheet";
import { CameraScanPane } from "@/components/CameraScanPane";
import { partName } from "@/lib/labels";
import { CLOTHING_AUDIENCE_OPTIONS } from "@/lib/clothingAudience";
import { SmartImage } from "@/components/SmartImage";
import clsx from "clsx";
import { typeName } from "@/lib/format";

/** Locations and order steps: no workstation worker needed. */
const STAFF_OPTIONAL: string[] = ["RECEIVED", "OFF_SITE", "SHOWROOM", "READY", "PACKAGING", "DELIVERED"];
/** Steps that only ever happen off-site (cannot be moved into the shop). */
const OFF_SITE_ONLY = ["FRINGE_TWISTING"];

type ScanResult = { ok: boolean; action: string; message: string; scanDetails: ScanDetails };

/**
 * Scan → see who and what it is → ONE big button for the next step
 * (received, give to worker, done → next station, back from off-site).
 * Everything else is behind "Details".
 */
export function ScanPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [barcode, setBarcode] = useState(searchParams.get("barcode") || "");
  const [details, setDetails] = useState<ScanDetails | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [editing, setEditing] = useState(false);
  // Next-step worker (pre-filled with the planned one; "Change" to pick another).
  const [workerId, setWorkerId] = useState("");
  const [picking, setPicking] = useState(false);
  // Done at a station / back from off-site: scan it out to the manager (default)
  // or give it straight to the next station.
  const [direct, setDirect] = useState(false);
  const [workers, setWorkers] = useState<Staff[]>([]);
  // Off-site trip: who takes it is free text, never a staff record.
  const [tripName, setTripName] = useState("");
  const [tripPhone, setTripPhone] = useState("");
  const [tripDue, setTripDue] = useState("");
  /** Registered outside makers (a typed name that matches one goes in their pay log). */
  const [makers, setMakers] = useState<Array<{ _id: string; name: string }>>([]);
  useEffect(() => {
    apiJson<Array<{ _id: string; name: string }>>("/api/off-site/makers").then(setMakers).catch(() => {});
  }, []);

  const manager = isManagerRole(user?.role);
  const canCheck = manager || isFloorRole(user?.role);
  const canLabels = canSee(user?.role, "labels");
  // Sending off-site happens on the Off-site page (maker, due date, message).
  const offSitePage = canSee(user?.role, "offsite");
  const move = details?.production?.move;
  const isOrderScan = details?.scanKind === "order" || !details?.item;
  // Owner/admin can change a ready-made piece until it has gone to the shop.
  const canEditPiece =
    canEditReadyMade(user?.role) &&
    Boolean(details?.order.forStock && details.item) &&
    details?.order.productionStatus !== "delivered" &&
    !details?.order.siblingItems?.some((g) => g._id === details.item?._id && g.handedOverAt);
  const toStage = move?.toStage || "";
  const goingOffSite = Boolean(move && (move.toOffSite || move.kind === "send"));
  const scanOutMode = Boolean(move && (move.kind === "transfer" || move.kind === "back") && !move.partDone && !direct);

  useEffect(() => {
    const fromUrl = searchParams.get("barcode");
    if (fromUrl) {
      setBarcode(fromUrl);
      void lookupBarcode(fromUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useChanged(async () => {
    if (!details) return;
    await lookupBarcode(barcode, true);
  });

  // New garment or new step: reset the form to the suggestion.
  useEffect(() => {
    setWorkerId(move?.worker?._id || "");
    setPicking(false);
    setDirect(false);
    setTripName("");
    setTripPhone("");
    setTripDue("");
  }, [details?.item?._id, move?.kind, move?.toStage, move?.worker?._id]);

  useEffect(() => {
    if (!move?.needsWorker || !toStage) {
      setWorkers([]);
      return;
    }
    let cancelled = false;
    apiJson<Staff[]>(`/api/staff?stage=${encodeURIComponent(toStage)}&includeInactive=false`)
      .then((list) => !cancelled && setWorkers(list))
      .catch(() => !cancelled && setWorkers([]));
    return () => {
      cancelled = true;
    };
  }, [move?.needsWorker, toStage]);

  async function lookupBarcode(value: string, quiet = false) {
    const v = value.trim();
    if (!v) return;
    try {
      const data = await apiJson<{ scanDetails: ScanDetails }>(
        `/api/production/lookup?barcodeValue=${encodeURIComponent(v)}`
      );
      setDetails(data.scanDetails);
      setFeedback(null);
      setEditing(false);
      if (!quiet) {
        scanOkSound();
        // The answer sits above the camera: bring it into view.
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch (e) {
      if (!quiet) scanFailSound();
      setDetails(null);
      setFeedback({ ok: false, message: describeApiError(e, "Barcode not found") });
    }
  }

  function onDecoded(decoded: string) {
    setBarcode(decoded);
    void lookupBarcode(decoded);
  }

  /** `expect`: which way it is going, so a scan sent twice never does the opposite. */
  function scanCall(expect: "check_in" | "check_out", stage: string, staffId?: string, extra: Record<string, unknown> = {}) {
    return apiJson<ScanResult>("/api/production/scan", {
      method: "POST",
      body: JSON.stringify({ barcodeValue: barcode.trim(), stage, expect, staffId: staffId || undefined, ...extra })
    });
  }

  const workerName = () =>
    workers.find((w) => w._id === workerId)?.name || (workerId === move?.worker?._id ? move?.worker?.name : undefined);

  /** The chosen worker is busy with another garment: this one joins their pile. */
  const busyNote = () => {
    const name = workerName();
    if (move?.worker && workerId === move.worker._id) {
      if (!move.worker.busy) return "";
      const place = (move.worker.pile || 0) + 1;
      return `${name} is busy now — this goes on ${name}'s pile (#${place}) and starts when ${name} is free.`;
    }
    return workers.find((w) => w._id === workerId)?.status === "BUSY"
      ? `${name} is busy now — this goes on ${name}'s pile.`
      : "";
  };

  const trip = () => ({
    offSiteHandlerName: tripName.trim(),
    offSiteHandlerPhone: tripPhone.trim(),
    expectedReturnAt: tripDue || undefined,
    offSiteMakerId:
      makers.find((mk) => mk.name.trim().toLowerCase() === tripName.trim().toLowerCase())?._id || undefined
  });

  /**
   * Do the main move. Scan out (default when done / back): it comes back to the
   * manager. Direct: out of here and into the next station in one go.
   */
  async function doMove(m: NextMove, outOnly = false) {
    if (!details?.item?._id) return;
    setBusy(true);
    setFeedback(null);
    let step = "";
    try {
      let result: ScanResult | { message: string; scanDetails: ScanDetails } | null = null;
      if (outOnly && m.kind === "transfer") {
        const holder =
          m.holder?._id || details.production?.currentWorker?._id || details.production?.assignment?.staff?._id || workerId;
        result = await scanCall("check_out", m.fromStage!, holder);
      } else if (outOnly && m.kind === "back") {
        result = await scanCall("check_out", "OFF_SITE");
      } else if (m.kind === "receive") {
        result = await apiJson(`/api/production/items/${details.item._id}/receive`, { method: "POST", body: "{}" });
      } else if (m.kind === "send" && offSitePage) {
        navigate(`/off-site?send=${encodeURIComponent(details.item._id)}`);
        return;
      } else if (m.kind === "send") {
        result = await scanCall("check_in", "OFF_SITE", undefined, trip());
      } else if (m.kind === "back" && !m.toStage) {
        result = await scanCall("check_out", "OFF_SITE");
      } else if (m.kind === "start" || m.kind === "back") {
        result = await scanCall("check_in", m.toStage!, workerId);
      } else if (m.kind === "transfer") {
        const holder =
          m.holder?._id || details.production?.currentWorker?._id || details.production?.assignment?.staff?._id || workerId;
        step = `Checked out of ${stageLabel(m.fromStage || "")}`;
        result = await scanCall("check_out", m.fromStage!, holder);
        if (m.toOffSite && offSitePage) {
          navigate(`/off-site?send=${encodeURIComponent(details.item._id)}`);
          return;
        }
        if (m.toOffSite) result = await scanCall("check_in", "OFF_SITE", undefined, trip());
        else if (m.toStage) result = await scanCall("check_in", m.toStage, m.needsWorker ? workerId : undefined);
        step = "";
      }
      if (result) {
        setDetails(result.scanDetails);
        const piled = !outOnly && m.needsWorker && !m.toOffSite && m.kind !== "send" && busyNote();
        setFeedback({
          ok: true,
          message: outOnly
            ? scanOutMessage(m)
            : piled
            ? `Given to ${workerName()} — on the pile, starts when ${workerName()} is free`
            : moveDoneMessage(m, workerName(), tripName)
        });
      }
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "Could not move it";
      await lookupBarcode(barcode, true);
      scanFailSound();
      setFeedback({ ok: false, message: step ? `${step}, but: ${message}` : message });
    } finally {
      setBusy(false);
    }
  }

  /** The worker takes this garment from their pile now (the current one goes back on it). */
  async function startNow() {
    if (!details?.item?._id) return;
    setBusy(true);
    try {
      const r = await apiJson<{ scanDetails: ScanDetails }>(`/api/production/items/${details.item._id}/start`, {
        method: "POST",
        body: "{}"
      });
      setDetails(r.scanDetails);
      setFeedback({ ok: true, message: `${move?.holder?.name || "Worker"} is working on it now` });
    } catch (e) {
      setFeedback({ ok: false, message: e instanceof ApiError ? e.message : "Could not start it" });
    } finally {
      setBusy(false);
    }
  }

  /** Route change for this garment only: send the next step out, or keep it in. */
  async function changeRoute(stage: string, offSite: boolean) {
    if (!details?.item?._id) return;
    setBusy(true);
    try {
      await apiJson(`/api/production/items/${details.item._id}/off-site-route`, {
        method: "POST",
        body: JSON.stringify({ stage, offSite })
      });
      await lookupBarcode(barcode, true);
      setFeedback({ ok: true, message: `${stageLabel(stage)} will be done ${offSite ? "off-site" : "in the shop"}` });
    } catch (e) {
      setFeedback({ ok: false, message: e instanceof ApiError ? e.message : "Could not change the route" });
    } finally {
      setBusy(false);
    }
  }

  const code = details
    ? isOrderScan
      ? details.order.barcodeValue || shortOrderId(details.order.orderId)
      : details.item?.labelBarcode || labelBarcode(details.order.orderId, 1, details.item?.barcodeValue)
    : "";

  return (
    <div className="-mx-4 min-h-[calc(100vh-4rem)] bg-canvas px-4 py-4 sm:-mx-6 sm:px-6 lg:py-5">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(340px,420px)] lg:items-start">
        <CameraScanPane onDecoded={onDecoded} compact={Boolean(details || feedback)} />

        <aside className="space-y-3">
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void lookupBarcode(barcode);
            }}
            className="flex gap-2"
          >
            <input
              id="barcode"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              className="ui-input mt-0 font-mono text-base"
              placeholder={t("Type a code: 1001-1")}
              aria-label="Barcode"
              autoComplete="off"
              autoFocus={window.matchMedia("(pointer: fine)").matches}
              enterKeyHint="search"
            />
            <Button type="submit" variant="secondary">
              {t("Find")}
            </Button>
          </form>

          {feedback && (
            <div
              className={clsx(
                "glass-note rise flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-semibold",
                feedback.ok ? "glass-good text-accent" : "glass-bad text-red-800"
              )}
              role="status"
            >
              <NavIcon name={feedback.ok ? "check" : "alert"} className={clsx("h-5 w-5 shrink-0", feedback.ok && "draw")} />
              <span>{feedback.message}</span>
            </div>
          )}

          {!details ? (
            <div className="rounded-2xl border border-line bg-surface px-4 py-10 text-center text-sm text-ink-muted">
              {t("Scan a label to see what to do with it.")}
            </div>
          ) : isOrderScan ? (
            <OrderScan details={details} code={code} canCheck={canCheck} onDone={(d, msg) => { setDetails(d); setFeedback({ ok: true, message: msg }); }} onError={(msg) => { scanFailSound(); setFeedback({ ok: false, message: msg }); }} />
          ) : (
            <>
              <KindBand details={details} />
              {/* Who and what */}
              <section className="rounded-2xl border border-line bg-surface p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-xl font-semibold text-ink">
                      {details.customer?.name || (details.order.forStock ? t("Ready-made") : "—")}
                    </p>
                    <p className="text-sm text-ink-muted">
                      {typeName(details.item?.clothingType)}
                      {details.group?.name ? ` · ${details.group.name}` : ""}
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-ink-faint">{code}</p>
                  </div>
                  {details.item?.images?.[0]?.imageUrl ? (
                    <SmartImage src={details.item.images[0].imageUrl} alt="" className="h-14 w-14 shrink-0 rounded-control object-cover" />
                  ) : null}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                  {details.order.productionStatus === "delivered" ? (
                    <Chip tone="plain">{t("Delivered")}</Chip>
                  ) : (
                    <Chip tone={details.timing.overdue ? "red" : "plain"}>
                      {daysLabel(details.timing.daysRemaining, details.timing.overdue)} · {formatDate(details.timing.requiredCompletionDate)}
                    </Chip>
                  )}
                  {details.order.priority && details.order.priority !== "NORMAL" && <Chip tone="amber">{details.order.priority}</Chip>}
                </div>
                <p className="mt-3 flex items-center gap-1.5 text-sm text-ink">
                  <span
                    aria-hidden
                    className={clsx(
                      "h-2 w-2 shrink-0 rounded-full",
                      stageTone(
                        details.order.productionStatus === "delivered"
                          ? "DELIVERED"
                          : move?.kind === "transfer"
                            ? move.fromStage
                            : details.production?.offSiteTrip && !details.production.offSiteTrip.returnedAt
                              ? "OFF_SITE"
                              : move?.kind === "none" && !move.waitsForWhole?.length
                                ? "SHOWROOM"
                                : "storage"
                      ).dot
                    )}
                  />
                  <span className="text-ink-muted">{t("Now:")} </span>
                  <span className="font-semibold">{whereNow(details)}</span>
                </p>
              </section>

              {/* The one thing to do */}
              {move && canCheck && (
                <section className="space-y-3 border-2 border-accent bg-surface p-4">
                  <MoveBody move={move} scanOut={scanOutMode} delivered={details.order.productionStatus === "delivered"} stock={details.order.forStock} />
                  {move.kind === "parts" && details.item && (
                    <Link
                      to={`/orders/${encodeURIComponent(details.order.orderId)}/print-labels?parts=${details.item._id}`}
                      className="flex min-h-11 w-full items-center justify-center rounded-control border border-line bg-surface px-3 text-sm font-semibold text-ink hover:bg-canvas"
                    >
                      Print part labels ({move.parts?.total || 0}) — stick them on the cut pieces
                    </Link>
                  )}

                  {move.needsWorker && ["start", "transfer", "back"].includes(move.kind) && !scanOutMode && (
                    <div className="space-y-1 text-sm">
                      {!picking && workerId ? (
                        <p className="flex items-center justify-between gap-2">
                          <span>
                            <span className="text-ink-muted">{stageLabel(toStage)}: </span>
                            <span className="font-semibold text-ink">{workerName()}</span>
                            {move.worker?.status === "OFF_DUTY" && workerId === move.worker._id && (
                              <span className="ml-1 text-xs font-semibold text-amber-800">(off duty)</span>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => setPicking(true)}
                            className="text-xs font-semibold text-accent underline"
                          >
                            {t("Change")}
                          </button>
                        </p>
                      ) : workers.length ? (
                        <label className="block">
                          <span className="ui-label">{t("{step} worker", { step: stageLabel(toStage) })}</span>
                          <select value={workerId} onChange={(e) => setWorkerId(e.target.value)} className="ui-input text-base">
                            <option value="">{t("Choose…")}</option>
                            {move.worker && !workers.some((w) => w._id === move.worker!._id) && (
                              <option value={move.worker._id}>{move.worker.name} (planned) · no skill on record</option>
                            )}
                            {workers.map((s) => (
                              <option key={s._id} value={s._id}>
                                {s.name}
                                {s._id === move.worker?._id ? " (planned)" : ""}
                                {s.status === "BUSY" ? " · busy" : ""} · {s.activeAssignmentCount || 0} in queue
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <p className="text-amber-900">
                          No one has the {stageLabel(toStage)} skill.{" "}
                          {manager && (
                            <Link to="/staff" className="font-semibold underline">
                              Add it under Staff
                            </Link>
                          )}
                        </p>
                      )}
                      {workerId && busyNote() && <p className="text-xs text-amber-900">{busyNote()}</p>}
                    </div>
                  )}

                  {goingOffSite && move.kind !== "receive" && !scanOutMode && offSitePage && (
                    <p className="max-sm:hidden text-xs text-ink-muted">
                      Opens the Off-site page: choose the maker and due date, then send them the order details.
                    </p>
                  )}
                  {goingOffSite && move.kind !== "receive" && !scanOutMode && !offSitePage && (
                    <div className="space-y-2 bg-amber-50 p-3">
                      <p className="text-xs font-semibold text-amber-900">Who is taking it? (optional)</p>
                      <input value={tripName} onChange={(e) => setTripName(e.target.value)} className="ui-input mt-0" placeholder="Name" maxLength={120} list="scan-makers" />
                      <datalist id="scan-makers">
                        {makers.map((mk) => (
                          <option key={mk._id} value={mk.name} />
                        ))}
                      </datalist>
                      <div className="grid grid-cols-2 gap-2">
                        <input value={tripPhone} onChange={(e) => setTripPhone(e.target.value)} className="ui-input mt-0" placeholder="Phone" inputMode="tel" maxLength={40} />
                        <input type="date" value={tripDue} onChange={(e) => setTripDue(e.target.value)} className="ui-input mt-0" aria-label="Expected back" />
                      </div>
                    </div>
                  )}

                  {move.holder && !move.holder.started && (
                    <p className="text-xs text-ink-muted">
                      Waiting in {move.holder.name}'s pile
                      {move.holder.pilePosition ? ` (#${move.holder.pilePosition})` : ""}
                      {move.holder.workingOn ? ` — working on a ${move.holder.workingOn} now` : ""}.
                    </p>
                  )}
                  {move.kind !== "none" && move.kind !== "parts" && (
                    <Button
                      type="button"
                      size="lg"
                      className="w-full"
                      disabled={busy || (!scanOutMode && move.needsWorker && !workerId)}
                      onClick={() => void doMove(move, scanOutMode)}
                    >
                      {busy ? t("Working…") : scanOutMode ? scanOutLabel(move) : moveButtonLabel(move, workerName())}
                    </Button>
                  )}
                  {(move.kind === "transfer" || move.kind === "back") && !move.partDone && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setDirect((v) => !v)}
                      className="w-full text-center text-sm font-semibold text-accent disabled:opacity-50"
                    >
                      {direct
                        ? t("Scan it out to the manager instead")
                        : t("Or give it straight to {step}", { step: move.toOffSite ? t("Off-site") : stageLabel(move.toStage || "") })}
                    </button>
                  )}
                  {move.holder && !move.holder.started && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void startNow()}
                      className="w-full text-center text-sm font-semibold text-accent disabled:opacity-50"
                    >
                      {t("{name} starts this one now", { name: move.holder.name })}
                    </button>
                  )}
                </section>
              )}

              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={() => setShowDetails((v) => !v)} aria-expanded={showDetails}>
                  {showDetails ? t("Hide details") : t("Details")}
                </Button>
                {canEditPiece && (
                  <Button type="button" variant="secondary" onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
                    {editing ? "Close edit" : "Edit price & details"}
                  </Button>
                )}
                {canLabels && (
                  <Link to="/labels" className="inline-flex min-h-10 items-center rounded-control border border-line px-3 text-sm font-medium text-ink hover:bg-surface">
                    {t("Print label")}
                  </Link>
                )}
                {details.item?._id && (
                  <Link
                    to={`/garments/${encodeURIComponent(details.item._id)}`}
                    className="inline-flex min-h-10 items-center rounded-control border border-line px-3 text-sm font-medium text-ink hover:bg-surface"
                  >
                    {t("Garment page")}
                  </Link>
                )}
              </div>

              <GarmentActions key={details.item?._id} details={details} onChange={setDetails} />
              {editing && canEditPiece && details.item && (
                <EditReadyMade
                  item={details.item}
                  onCancel={() => setEditing(false)}
                  onSaved={async (message) => {
                    await lookupBarcode(code, true);
                    setFeedback({ ok: true, message });
                  }}
                />
              )}

              {showDetails && (
                <ItemDetails
                  details={details}
                  manager={manager}
                  busy={busy}
                  move={move}
                  onRoute={changeRoute}
                />
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function whereNow(d: ScanDetails) {
  const p = d.production;
  const m = p?.move;
  if (p?.offSiteTrip && !p.offSiteTrip.returnedAt) {
    const trip = p.offSiteTrip;
    return `${t("Off-site")}${trip.handlerName ? ` · ${trip.handlerName}` : ""}${trip.expectedReturnAt ? ` · ${formatDate(trip.expectedReturnAt)}` : ""}`;
  }
  if (m?.kind === "transfer" && m.fromStage) {
    const h = m.holder;
    if (h && !h.started) {
      return `${stageLabel(m.fromStage)} · in ${h.name}'s pile${h.pilePosition ? ` (#${h.pilePosition})` : ""}`;
    }
    const who = h?.name || p?.currentWorker?.name;
    return `${stageLabel(m.fromStage)}${who ? ` · ${who} working on it` : ""}`;
  }
  if (d.order.productionStatus === "delivered") return t("Delivered");
  if (m?.waitsForWhole?.length) return `Waiting for the whole garment (${m.waitsForWhole.map((s) => stageLabel(s)).join(", ")})`;
  if (m?.kind === "none") return stageLabel(d.timing.currentStage || "SHOWROOM");
  if (m && !m.received && (m.kind === "receive")) return t("With the manager");
  return `${t("With the manager")}${m?.toStage && m.kind !== "receive" ? ` · next: ${m.toOffSite ? "off-site" : stageLabel(m.toStage)}` : ""}`;
}

function MoveBody({ move, scanOut, delivered, stock }: { move: NextMove; scanOut?: boolean; delivered?: boolean; stock?: boolean }) {
  const to = move.toOffSite ? t("Off-site") : stageLabel(move.toStage || "");
  if (scanOut) {
    return (
      <div>
        <p className="ui-label">{move.kind === "back" ? t("Came back?") : t("Finished at {step}?", { step: stageLabel(move.fromStage || "") })}</p>
        <p className="text-lg font-semibold text-ink">{t("Scan it out — back with the manager")}</p>
        <p className="max-sm:hidden text-xs text-ink-muted">{t("Then it shows on the Floor under “With the manager”. Next: {to}.", { to })}</p>
      </div>
    );
  }
  switch (move.kind) {
    case "receive":
      return (
        <div>
          <p className="ui-label">{t("First scan")}</p>
          <p className="text-lg font-semibold text-ink">{t("It arrived at the manager")}</p>
        </div>
      );
    case "transfer":
      return (
        <div>
          <p className="ui-label">{t("Finished at {step}?", { step: stageLabel(move.fromStage || "") })}</p>
          <p className="text-lg font-semibold text-ink">
            {move.partDone ? t("Back to the manager — waits for the other parts") : t("Next: {to}", { to })}
          </p>
          {move.toOffSite && move.offSiteFor.length > 0 && (
            <p className="text-xs text-ink-muted">{t("For {steps}", { steps: move.offSiteFor.map((s) => stageLabel(s)).join(", ") })}</p>
          )}
        </div>
      );
    case "back":
      return (
        <div>
          <p className="ui-label">{t("Came back?")}</p>
          <p className="text-lg font-semibold text-ink">
            {move.partDone ? t("Back to the manager — waits for the other parts") : t("Next: {to}", { to })}
          </p>
        </div>
      );
    case "parts":
      return (
        <div>
          <p className="ui-label">Made in parts</p>
          <p className="text-lg font-semibold text-ink">
            {move.parts?.ready || 0} of {move.parts?.total || 0} parts ready
          </p>
          <p className="max-sm:hidden text-xs text-ink-muted">
            Scan the part labels ({move.parts?.codes.map(partName).join(", ")}) to move them. This garment goes to
            final sewing when all parts are ready.
          </p>
        </div>
      );
    case "none":
      if (move.waitsForWhole?.length) {
        return (
          <div>
            <p className="ui-label">Not yet</p>
            <p className="text-lg font-semibold text-ink">
              First the whole garment: {move.waitsForWhole.map((s) => stageLabel(s)).join(", ")}
            </p>
            <p className="max-sm:hidden text-xs text-ink-muted">
              The parts start after that. Scan the garment's own label to move it.
            </p>
          </div>
        );
      }
      if (move.partDone) {
        return (
          <div>
            <p className="ui-label">Part done</p>
            <p className="text-lg font-semibold text-ink">Waiting for the other parts</p>
            <p className="max-sm:hidden text-xs text-ink-muted">Scan the garment label when every part is ready — it goes to final sewing.</p>
          </div>
        );
      }
      if (delivered) {
        return (
          <div>
            <p className="ui-label">{t("Complete")}</p>
            <p className="text-lg font-semibold text-emerald-800">{stock ? "✓ Sent to the shop" : "✓ Delivered to the customer"}</p>
          </div>
        );
      }
      return (
        <div>
          <p className="ui-label">{t("Nothing to do")}</p>
          <p className="text-lg font-semibold text-ink">
            {stock ? t("Finished — scan the order label to send it to the shop") : t("Finished — scan the order label to pack it")}
          </p>
        </div>
      );
    default:
      return (
        <div>
          <p className="ui-label">{t("Next step")}</p>
          <p className="text-lg font-semibold text-ink">{to}</p>
          {move.toOffSite && move.offSiteFor.length > 0 && (
            <p className="text-xs text-ink-muted">{t("For {steps}", { steps: move.offSiteFor.map((s) => stageLabel(s)).join(", ") })}</p>
          )}
        </div>
      );
  }
}

function moveButtonLabel(m: NextMove, workerName?: string) {
  const to = m.toOffSite ? t("Off-site") : stageLabel(m.toStage || "");
  const who = m.needsWorker && workerName ? ` · ${workerName}` : "";
  if (m.partDone && m.kind === "transfer") return t("Done → back to the manager");
  if (m.partDone && m.kind === "back") return t("Back → to the manager");
  switch (m.kind) {
    case "receive":
      return t("Received at the shop");
    case "send":
      return t("Send off-site →");
    case "transfer":
      return `${t("Done → {to}", { to })}${who}`;
    case "back":
      return `${t("Back → {to}", { to })}${who}`;
    default:
      return `${t("Give to {to}", { to })}${who}`;
  }
}

function scanOutLabel(m: NextMove) {
  return m.kind === "back" ? t("Back → with the manager") : t("Scan out — {step} done", { step: stageLabel(m.fromStage || "") });
}

function scanOutMessage(m: NextMove) {
  const to = m.toOffSite ? "off-site" : stageLabel(m.toStage || "");
  const what = m.kind === "back" ? "Back from off-site" : `Scanned out of ${stageLabel(m.fromStage || "")}`;
  return `${what} — with you now. Next: ${to}`;
}

function moveDoneMessage(m: NextMove, workerName?: string, tripName?: string) {
  if (m.kind === "receive") return t("Received — put it in storage");
  if (m.partDone) return "Done — back to the manager, waiting for the other parts";
  if (m.toOffSite || m.kind === "send") return `Sent off-site${tripName ? ` with ${tripName}` : ""}`;
  return `${t("Now at {step}", { step: stageLabel(m.toStage || "") })}${workerName && m.needsWorker ? ` · ${workerName}` : ""}`;
}

function Chip({ tone, children }: { tone: "plain" | "red" | "amber"; children: React.ReactNode }) {
  return (
    <span
      className={clsx(
        "rounded-control px-2 py-0.5 font-medium",
        tone === "red" ? "bg-red-50 text-red-800" : tone === "amber" ? "bg-amber-50 text-amber-900" : "bg-canvas text-ink-muted"
      )}
    >
      {children}
    </span>
  );
}

function ItemDetails({
  details,
  manager,
  busy,
  move,
  onRoute
}: {
  details: ScanDetails;
  manager: boolean;
  busy: boolean;
  move?: NextMove;
  onRoute: (stage: string, offSite: boolean) => void;
}) {
  const next = move?.toStage;
  const canSendOut =
    manager && next && !move?.toOffSite && !STAFF_OPTIONAL.includes(next) && ["start", "transfer", "back"].includes(move?.kind || "");
  const keepIn = (move?.offSiteFor || []).filter((s) => !OFF_SITE_ONLY.includes(s));
  return (
    <div className="space-y-3">
      <section className="rounded-2xl border border-line bg-surface p-4">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
          <Fact k="Order" v={shortOrderId(details.order.orderId)} />
          {details.order.forStock
            ? details.item?.unitPrice != null && <Fact k="Sale price" v={details.item.unitPrice ? formatMoney(details.item.unitPrice) : "Not set"} />
            : details.pricing && <Fact k="Balance" v={formatMoney(details.pricing.balanceRemaining)} />}
        </dl>
        {details.item && (
          <div className="mt-4">
            <SpecSheet item={details.item} />
          </div>
        )}
      </section>

      {manager && (canSendOut || (move?.toOffSite && keepIn.length > 0)) && (
        <section className="space-y-2 rounded-2xl border border-line bg-surface p-4">
          <p className="text-sm font-semibold text-ink">Change the route (this garment only)</p>
          {canSendOut && (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => onRoute(next!, true)}>
              Send {stageLabel(next!)} off-site instead
            </Button>
          )}
          {move?.toOffSite &&
            keepIn.map((st) => (
              <Button key={st} type="button" variant="secondary" disabled={busy} onClick={() => onRoute(st, false)}>
                Do {stageLabel(st)} in the shop instead
              </Button>
            ))}
        </section>
      )}

      {(details.production?.plan || []).length > 0 && (
        <section className="rounded-2xl border border-line bg-surface p-4">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-ink">Workers</p>
            {manager && (
              <Link
                to={`/distribution?q=${encodeURIComponent(details.item?.labelBarcode || details.item?.barcodeValue || "")}`}
                className="text-xs font-semibold text-accent underline"
              >
                Change workers
              </Link>
            )}
          </div>
          <WorkerPlan steps={details.production?.plan || []} />
        </section>
      )}

      {details.item?._id && (
        <section className="rounded-2xl border border-line bg-surface p-4">
          <p className="mb-3 text-sm font-semibold text-ink">What happened</p>
          <ProductionTimeline orderItemId={details.item._id} stages={details.production?.stageStates} />
        </section>
      )}
    </div>
  );
}

/** Order label (ORD-n): pack or hand over the whole order. */
/**
 * Order label (ORD-n): give the order to the customer.
 * - Everything finished → one "Hand over" (packs and delivers together); "Pack only" for later pickup.
 * - Some pieces finished → tick them and hand them over now (part delivery).
 * Money owed is only a warning, quiet for trusted customers, with "Take payment now".
 */
function OrderScan({
  details,
  code,
  canCheck,
  onDone,
  onError
}: {
  details: ScanDetails;
  code: string;
  canCheck: boolean;
  onDone: (d: ScanDetails, message: string) => void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState(false);
  const [paidNow, setPaidNow] = useState<{ paid: number; balance: number } | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  // Ready-made pieces have no customer: they leave production "to the shop", nothing is owed.
  const stock = Boolean(details.order.forStock);
  const owed = stock ? 0 : Math.max(0, paidNow ? paidNow.balance : details.pricing?.balanceRemaining || 0);
  const paidSoFar = paidNow ? paidNow.paid : details.pricing?.depositPaid || 0;
  const trusted = Boolean(details.customer?.trusted);
  const delivered = details.production?.action === "done" || details.order.productionStatus === "delivered";
  const packed = !delivered && Boolean(details.order.packedAt || details.order.productionStatus === "ready_for_pickup");
  const garments = details.order.siblingItems || [];
  const given = garments.filter((g) => g.handedOverAt);
  const left = garments.filter((g) => !g.handedOverAt);
  const finishedLeft = left.filter((g) => g.currentStage === "SHOWROOM");
  const allFinished = left.length > 0 && finishedLeft.length === left.length;
  const canHandOverAll = !delivered && (packed || allFinished);
  const partial = !delivered && !canHandOverAll && finishedLeft.length > 0;

  async function scanAs(stage: "PACKAGING" | "DELIVERED") {
    setBusy(true);
    try {
      const r = await apiJson<ScanResult>("/api/production/scan", {
        method: "POST",
        body: JSON.stringify({ barcodeValue: code, stage })
      });
      onDone(r.scanDetails, r.message);
    } catch (e) {
      onError(e instanceof ApiError ? e.message : "Could not do that");
    } finally {
      setBusy(false);
    }
  }

  async function handOverPicked() {
    setBusy(true);
    try {
      const r = await apiJson<{ message: string }>(`/api/payments/order/${encodeURIComponent(details.order.orderId)}/hand-over`, {
        method: "POST",
        body: JSON.stringify({ itemIds: picked })
      });
      const fresh = await apiJson<{ scanDetails: ScanDetails }>(`/api/production/lookup?barcodeValue=${encodeURIComponent(code)}`);
      setPicked([]);
      onDone(fresh.scanDetails, r.message);
    } catch (e) {
      onError(e instanceof ApiError ? e.message : "Could not hand over");
    } finally {
      setBusy(false);
    }
  }

  function status(g: (typeof garments)[number]) {
    if (delivered || g.handedOverAt) return stock ? "Sent to the shop" : "Given to the customer";
    if (g.currentStage === "SHOWROOM") return packed ? "Packed" : "Finished";
    return stageLabel(g.currentStage || "") || "Not started";
  }

  const money = owed > 0 && (canHandOverAll || partial) && (
    <div className={trusted ? "space-y-2 rounded-2xl border border-line px-3 py-2" : "space-y-2 bg-amber-50 px-3 py-2"}>
      <p className={trusted ? "text-sm text-ink-muted" : "text-sm text-amber-900"}>
        <span className="font-semibold">{formatMoney(owed)} still to pay</span> · paid {formatMoney(paidSoFar)} of{" "}
        {formatMoney(details.pricing?.totalAgreedPrice)}.{" "}
        {trusted ? "Trusted customer — fine to hand over." : "Collect it if you can — you can still hand it over."}
      </p>
      {paying ? (
        <PaymentForm
          orderId={details.order.orderId}
          suggested={owed}
          onSaved={(m) => {
            setPaidNow({ paid: m.paid, balance: m.balance });
            setPaying(false);
          }}
          onCancel={() => setPaying(false)}
        />
      ) : (
        <Button type="button" size="sm" variant="secondary" onClick={() => setPaying(true)}>
          Take payment now
        </Button>
      )}
    </div>
  );

  return (
    <>
    <KindBand details={details} />
    <section className="space-y-3 rounded-2xl border border-line bg-surface p-4">
      <div>
        <p className="text-xl font-semibold text-ink">{details.customer?.name || (stock ? "Ready-made" : "—")}</p>
        <p className="text-sm text-ink-muted">
          Whole order · <span className="font-mono">{code}</span>
          {given.length > 0 && !delivered ? ` · ${given.length} of ${garments.length} ${stock ? "sent" : "given"}` : ""}
        </p>
      </div>
      <ul className="divide-y divide-line text-sm">
        {garments.map((g) => {
          const tickable = partial && canCheck && !g.handedOverAt && g.currentStage === "SHOWROOM";
          return (
            <li key={g._id} className="flex items-center justify-between gap-2 py-1.5">
              {tickable ? (
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-ink">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    checked={picked.includes(g._id)}
                    onChange={(e) => setPicked((p) => (e.target.checked ? [...p, g._id] : p.filter((x) => x !== g._id)))}
                  />
                  {typeName(g.clothingType)}
                </label>
              ) : (
                <span className="text-ink">{typeName(g.clothingType)}</span>
              )}
              <span className="text-ink-muted">{status(g)}</span>
            </li>
          );
        })}
      </ul>
      {delivered ? (
        <div className="flex items-center gap-3 glass-note glass-good rounded-2xl px-4 py-3">
          <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-white">
            <NavIcon name="check" className="draw h-5 w-5" />
          </span>
          <div>
            <p className="font-semibold text-accent">{stock ? "Sent to the shop" : "Delivered"}</p>
            <p className="text-xs text-ink-muted">
              {stock ? "Out of production. Nothing left to do." : owed > 0 ? `Given to the customer · ${formatMoney(owed)} still to pay.` : "Given to the customer. Nothing left to do."}
            </p>
          </div>
        </div>
      ) : !canCheck ? null : canHandOverAll ? (
        <>
          {money}
          {paidNow && owed === 0 && <p className="glass-note glass-good rounded-2xl px-4 py-3 text-sm font-semibold text-accent">Paid in full.</p>}
          <Button type="button" size="lg" className="w-full" disabled={busy} onClick={() => void scanAs("DELIVERED")}>
            {busy ? "Working…" : stock ? "Send to the shop" : "Hand over to the customer"}
          </Button>
          {!packed && !stock && (
            <Button type="button" variant="secondary" className="w-full" disabled={busy} onClick={() => void scanAs("PACKAGING")}>
              Pack only — picked up later
            </Button>
          )}
        </>
      ) : partial ? (
        <>
          <p className="text-sm text-ink-muted">
            {left.length - finishedLeft.length} still in production. Tick the finished pieces to{" "}
            {stock ? "send to the shop now" : "give them now"}.
          </p>
          {picked.length > 0 && money}
          <Button type="button" className="w-full" disabled={busy || !picked.length} onClick={() => void handOverPicked()}>
            {busy
              ? "Working…"
              : picked.length
                ? stock
                  ? `Send ${picked.length} to the shop`
                  : `Give ${picked.length} now`
                : stock
                  ? "Tick what to send"
                  : "Tick what to give"}
          </Button>
        </>
      ) : (
        <p className="bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Nothing finished yet: {left.length} garment{left.length === 1 ? "" : "s"} still in production.
        </p>
      )}
    </section>
    </>
  );
}

const MEASURE_LABELS: Record<string, string> = {
  chest: "Chest",
  breast: "Breast",
  waist: "Waist",
  shoulder: "Shoulder",
  arm: "Arm length",
  armhole: "Armhole",
  neck: "Neck",
  height: "Length",
  inseam: "Trouser height",
  vest: "Hip",
  wrist: "Wrist",
  bicep: "Upper arm",
  thigh: "Thigh",
  rise: "Patlet",
  hem: "Veil",
  bodiceLength: "Length (shoulder to waist)",
  skirtLength: "Length (waist to foot)"
};

/** Owner/admin: change a ready-made piece's sale price and specs after scanning it. */
function EditReadyMade({
  item,
  onSaved,
  onCancel
}: {
  item: NonNullable<ScanDetails["item"]>;
  onSaved: (message: string) => Promise<void> | void;
  onCancel: () => void;
}) {
  const m = (item.measurements || {}) as Record<string, string | undefined>;
  // Only the sizes this piece was made with.
  const sizeKeys = Object.keys(MEASURE_LABELS).filter((k) => m[k]);
  const [f, setF] = useState({
    unitPrice: String(item.unitPrice ?? ""),
    color: item.color || "",
    fabricType: item.fabricType || "",
    size: item.size || "adult",
    audience: item.audience || "",
    length: item.length || "",
    notes: item.notes || ""
  });
  const [sizes, setSizes] = useState<Record<string, string>>(() => Object.fromEntries(sizeKeys.map((k) => [k, String(m[k] ?? "")])));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function save(e: FormEvent) {
    e.preventDefault();
    const price = Number(f.unitPrice);
    if (f.unitPrice === "" || !Number.isFinite(price) || price < 0) return setErr("Enter a sale price (0 or more).");
    if (!f.color.trim() || !f.fabricType.trim()) return setErr("Colour and fabric can't be empty.");
    setBusy(true);
    setErr(null);
    try {
      const r = await apiJson<{ message: string }>(`/api/order-items/${item._id}/ready-made`, {
        method: "PATCH",
        body: JSON.stringify({ ...f, unitPrice: price, ...(sizeKeys.length ? { measurements: sizes } : {}) })
      });
      await onSaved(r.message);
    } catch (e2) {
      setErr(describeApiError(e2, "Could not save"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3 rounded-2xl border border-line bg-surface p-4">
      <p className="text-sm font-semibold text-ink">Edit {typeName(item.clothingType)}</p>
      <label className="block">
        <span className="ui-label">Sale price (ETB)</span>
        <input className="ui-input text-base tabular" type="number" min={0} inputMode="numeric" value={f.unitPrice} onChange={set("unitPrice")} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="ui-label">Colour</span>
          <input className="ui-input text-base" value={f.color} onChange={set("color")} />
        </label>
        <label className="block">
          <span className="ui-label">Fabric</span>
          <input className="ui-input text-base" value={f.fabricType} onChange={set("fabricType")} />
        </label>
        <label className="block">
          <span className="ui-label">For</span>
          <select className="ui-input text-base" value={f.audience} onChange={set("audience")}>
            <option value="">—</option>
            {CLOTHING_AUDIENCE_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label.replace(" clothing", "")}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="ui-label">Size</span>
          <select className="ui-input text-base" value={f.size} onChange={set("size")}>
            <option value="adult">Adult</option>
            <option value="kids">Kids</option>
            <option value="baby">Baby</option>
          </select>
        </label>
        {item.length ? (
          <label className="block">
            <span className="ui-label">Length</span>
            <select className="ui-input text-base" value={f.length} onChange={set("length")}>
              <option value="full">Full</option>
              <option value="short">Short</option>
            </select>
          </label>
        ) : null}
      </div>
      {sizeKeys.length > 0 && (
        <fieldset className="grid grid-cols-3 gap-3">
          <legend className="ui-label mb-1">Measurements (cm)</legend>
          {sizeKeys.map((k) => (
            <label key={k} className="block">
              <span className="text-xs text-ink-muted">{MEASURE_LABELS[k]}</span>
              <input
                className="ui-input mt-0.5 text-base tabular"
                inputMode="decimal"
                value={sizes[k]}
                onChange={(e) => setSizes((x) => ({ ...x, [k]: e.target.value }))}
              />
            </label>
          ))}
        </fieldset>
      )}
      <label className="block">
        <span className="ui-label">Notes</span>
        <textarea className="ui-input text-base" rows={2} value={f.notes} onChange={set("notes")} />
      </label>
      {err && <p className="bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
      <div className="flex gap-2">
        <Button type="submit" className="flex-1" disabled={busy}>
          {busy ? "Saving…" : "Save changes"}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * The first thing the scanner says: a ready-made piece for the shop (with its
 * sale price for logins that see money), and nothing for a customer's order.
 */
function KindBand({ details }: { details: ScanDetails }) {
  if (details.order.forStock) {
    const price = details.item?.unitPrice;
    return (
      <div className="flex items-center justify-between gap-3 rounded-control bg-accent px-4 py-3 text-white">
        <div>
          <p className="font-semibold">Ready-made · for the shop</p>
          <p className="text-xs text-white/80">No customer. Made in the workshop to sell.</p>
        </div>
        {price != null && (
          <p className="whitespace-nowrap text-lg font-semibold tabular">{price ? formatMoney(price) : "No price"}</p>
        )}
      </div>
    );
  }
  // A customer's garment needs no banner: the customer name is the card right below.
  return null;
}

function Fact({ k, v }: { k: string; v?: string }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-ink-faint">{k}</dt>
      <dd>{v || "—"}</dd>
    </div>
  );
}
