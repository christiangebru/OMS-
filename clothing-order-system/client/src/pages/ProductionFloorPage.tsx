import { t } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { apiJson, ApiError } from "@/lib/api";
import { StageIcon } from "@/components/StageIcon";
import { stageTone } from "@/lib/stageColors";
import { DuePill as Pill } from "@/components/StageChip";
import type { ProductionQueue, QueueItem } from "@/lib/types";
import { daysLabel, formatDate, stageLabel } from "@/lib/format";
import { PageHeader, ErrorState, Skeleton, EmptyState } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/context/AuthContext";
import { isManagerRole } from "@/lib/roles";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import {
  byUrgency,
  groupBoard,
  itemCode,
  lastDoneLabel,
  partNames,
  placeLabel,
  PLACES,
  workerOf,
  type BoardGroup
} from "@/lib/boardGroups";
import clsx from "clsx";
import { typeName } from "@/lib/format";

/**
 * Where every garment is right now: a picture of the whole floor, nothing to
 * press. One column per place; tap a card to see that person's whole order
 * (group → order → garments, accessories and parts). Moving things is done
 * with the scanner.
 */
export function ProductionFloorPage() {
  const { user } = useAuth();
  const manager = isManagerRole(user?.role);
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [roleStages, setRoleStages] = useState<string[] | null>(null);
  const [lateOnly, setLateOnly] = useState(false);
  // Phones show one place at a time, chosen from the tiles.
  const [picked, setPicked] = useState<string | null>(null);
  const [view, setView] = useState<"places" | "workers">(
    () => (localStorage.getItem("floorView") as "places" | "workers") || "places"
  );
  const [err, setErr] = useState<string | null>(null);
  // A person's order lit up across the columns (tapped "Show the whole order").
  const [linked, setLinked] = useState<{ id: string; pinned: boolean } | null>(null);
  // The order whose details are open.
  const [detail, setDetail] = useState<string | null>(null);
  const hydrated = useRef(false);

  const load = useCallback(async () => {
    try {
      if (manager) {
        const data = await apiJson<ProductionQueue>("/api/production/queue?lite=1");
        setItems(data.items || []);
        setRoleStages(null);
      } else {
        const data = await apiJson<{ stages: string[]; items: QueueItem[] }>("/api/production/floor");
        setItems(data.items || []);
        setRoleStages(data.stages?.length ? data.stages : null);
      }
      hydrated.current = true;
      setErr(null);
    } catch (e) {
      if (!hydrated.current) setErr(e instanceof ApiError ? e.message : "Could not load the floor");
    }
  }, [manager]);

  useEffect(() => {
    load();
  }, [load]);
  useLiveRefresh(load, 15000);

  if (err && !items) return <ErrorState title="Floor failed to load" message={err} onRetry={() => load()} />;
  if (!items) return <Skeleton className="h-48" />;

  const all = groupBoard(items);
  // Every part of a garment, wherever it is (also the finished ones the board hides).
  const family = new Map<string, QueueItem[]>();
  for (const r of items) {
    if (r.itemKind !== "part" || !r.parentItemId || r.assembledAt) continue;
    if (!family.has(r.parentItemId)) family.set(r.parentItemId, []);
    family.get(r.parentItemId)!.push(r);
  }
  for (const rows of family.values()) rows.sort((a, b) => partOrder(a.partCode) - partOrder(b.partCode));
  const groups = all.filter((g) => !lateOnly || g.lead.overdue).sort(byUrgency);
  // How many cards each person's order has on the floor.
  const cardsPerOrder = new Map<string, number>();
  for (const g of all) cardsPerOrder.set(g.lead.orderId, (cardsPerOrder.get(g.lead.orderId) || 0) + 1);
  const pinnedOrder = linked?.pinned ? items.filter((r) => r.orderId === linked.id) : [];
  const places = roleStages ? PLACES.filter((p) => roleStages.includes(p)) : PLACES;
  const lateCount = all.filter((g) => g.lead.overdue).length;
  const shown = picked && places.includes(picked) ? picked : places.find((p) => groups.some((g) => g.place === p)) || places[0];

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("Floor")}
        hint={t("Where every garment is. Tap one to see its whole order.")}
        actions={
          <Link to="/scan">
            <Button size="lg">{t("Scan")}</Button>
          </Link>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ["places", "By place"],
            ["workers", "By worker"]
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            onClick={() => {
              setView(key);
              localStorage.setItem("floorView", key);
            }}
            className={clsx(
              "min-h-9 rounded-control border px-3 text-xs font-semibold",
              view === key ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface text-ink-muted"
            )}
          >
            {t(label)}
          </button>
        ))}
      {lateCount > 0 && (
        <button
          type="button"
          onClick={() => setLateOnly((v) => !v)}
          aria-pressed={lateOnly}
          className={clsx(
            "min-h-9 rounded-control border px-3 text-xs font-semibold",
            lateOnly ? "border-red-300 bg-red-50 text-red-800" : "border-line bg-surface text-ink-muted"
          )}
        >
          {lateOnly ? t("Showing late only · show all") : t("{n} late", { n: lateCount })}
        </button>
      )}
      </div>

      {pinnedOrder.length > 0 && (
        <div className="sticky top-2 z-20 rounded-lg border-2 border-accent bg-surface p-3 shadow-lift">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-ink">
              Showing {pinnedOrder[0].customer?.name || pinnedOrder[0].orderId}'s whole order on the floor
            </p>
            <button
              type="button"
              onClick={() => setLinked(null)}
              className="min-h-8 rounded-control border border-line px-2.5 text-xs font-semibold text-ink-muted hover:text-ink"
            >
              ✕ Stop showing
            </button>
          </div>
          <OrderTree rows={pinnedOrder} compact />
        </div>
      )}

      {groups.length === 0 ? (
        <EmptyState title={t("Nothing in production")} body="New orders appear here once they are created." />
      ) : view === "workers" ? (
        <WorkersView groups={groups} items={items} onOpen={setDetail} />
      ) : (
        <>
        <nav aria-label="Places" className="grid grid-cols-3 gap-2 sm:hidden">
          {places.map((place) => {
            const here = groups.filter((g) => g.place === place);
            const count = stackGroups(here).reduce((n, c) => n + c.count, 0);
            const on = place === shown;
            const late = here.some((g) => g.lead.overdue);
            const holdsLinked = Boolean(linked && here.some((g) => g.lead.orderId === linked.id));
            return (
              <button
                key={place}
                type="button"
                aria-pressed={on}
                onClick={() => setPicked(place)}
                className={clsx(
                  "flex min-h-[4.5rem] flex-col items-start justify-between rounded-control border p-2 text-left",
                  on ? "border-accent bg-accent text-white" : "border-line bg-surface text-ink",
                  holdsLinked && "ring-2 ring-accent ring-offset-1"
                )}
              >
                <span className={clsx("flex items-center gap-1.5 text-xl font-semibold tabular leading-none", !count && !on && "text-ink-faint")}>
                  {count}
                  {late && <span aria-label="Late" role="img" className="h-2 w-2 rounded-full bg-red-500" />}
                </span>
                <span className="text-xs font-medium leading-tight">{placeLabel(place)}</span>
              </button>
            );
          })}
        </nav>
        <div className="sm:-mx-4 sm:overflow-x-auto sm:px-4 sm:pb-2">
          <div className="flex flex-col gap-5 sm:flex-row sm:gap-3">
            {places.map((place) => {
              const cards = stackGroups(groups.filter((g) => g.place === place));
              const ready = place === "manager";
              return (
                <section
                  key={place}
                  className={clsx(
                    "shrink-0",
                    place !== shown && "hidden sm:block",
                    cards.length ? "sm:w-[232px] lg:min-w-[232px] lg:flex-1" : "sm:w-[132px]"
                  )}
                >
                  <div
                    className={clsx(
                      "mb-2 flex items-center justify-between gap-2 rounded-control border-t-4 px-2.5 py-1.5",
                      stageTone(place).edgeTop,
                      ready && cards.length ? "bg-accent text-white" : "bg-surface text-ink ring-1 ring-line"
                    )}
                  >
                    <h2 className="text-xs font-semibold">{placeLabel(place)}</h2>
                    <span
                      className={clsx(
                        "min-w-6 rounded-full px-1.5 text-center text-xs font-semibold tabular",
                        ready && cards.length ? "bg-white/20" : cards.length ? "bg-canvas" : "text-ink-faint"
                      )}
                    >
                      {cards.reduce((n, c) => n + c.count, 0)}
                    </span>
                  </div>
                  {PLACE_HINT[place] && cards.length > 0 && (
                    <p className="max-sm:hidden mb-2 px-0.5 text-[11px] leading-snug text-ink-muted">{t(PLACE_HINT[place])}</p>
                  )}
                  <ul className="space-y-2">
                    {cards.map(({ g, count }) => (
                      <li key={g.key}>
                        <FloorCard
                          g={g}
                          count={count}
                          family={g.isParts ? family.get(g.rows[0].parentItemId || "") || [] : []}
                          onFloor={cardsPerOrder.get(g.lead.orderId) || 1}
                          linked={linked}
                          onLink={setLinked}
                          onOpen={setDetail}
                        />
                      </li>
                    ))}
                    {!cards.length && <li className="px-0.5 text-xs text-ink-faint">{t("Empty")}</li>}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
        </>
      )}

      {detail && <OrderDialog rows={items.filter((r) => r.orderId === detail)} onClose={() => setDetail(null)} onShow={(id) => {
        setDetail(null);
        setLinked({ id, pinned: true });
      }} />}
    </div>
  );
}

const PLACE_HINT: Record<string, string> = {
  manager: "Not at a work station or with a worker."
};

function DuePill({ g }: { g: BoardGroup }) {
  return <Pill days={g.lead.daysRemaining} overdue={g.lead.overdue} text={daysLabel(g.lead.daysRemaining, g.lead.overdue)} />;
}

/** One line: where it stands and who has it / gets it next. */
function statusLine(g: BoardGroup): { icon: string; text: string; tone: "accent" | "plain" | "muted" } {
  const row = g.rows[0];
  const trip = g.rows.find((r) => r.offSiteTrip)?.offSiteTrip;
  if (g.place === "OFF_SITE") {
    const back = trip?.expectedReturnAt ? ` · back ${formatDate(trip.expectedReturnAt)}` : "";
    return { icon: "↗", text: `With ${trip?.handlerName || "outside"}${back}`, tone: "plain" };
  }
  if (g.place === "manager") {
    // Has some step been finished already, or is it still untouched?
    const ready = Boolean(row.lastDone);
    const next = row.nextStage;
    const planned = (g.lead.plan || []).find((st) => st.stage === next)?.staff?.name;
    const to = !next ? t("Next step") : next === "OFF_SITE" ? t("Off-site") : stageLabel(next);
    const done = ready ? (row.lastDone === "OFF_SITE" ? `${lastDoneLabel(row.lastDone)} · ` : `${t("{step} done", { step: lastDoneLabel(row.lastDone) })} · `) : "";
    return { icon: ready ? "✓" : "→", text: `${done}${t("Next: {to}", { to })}${planned ? ` · ${planned}` : ""}`, tone: ready ? "accent" : "plain" };
  }
  const piled = g.rows.find((r) => r.started === false);
  if (piled?.holder) return { icon: "◷", text: `In ${piled.holder.name}'s pile · #${piled.pilePosition || "?"}`, tone: "muted" };
  const who = workerOf(g);
  return { icon: "●", text: who ? t("{name} working on it", { name: who }) : "At the station", tone: "accent" };
}

/**
 * Identical pieces of one order at the same place and step (a ready-made batch
 * of 10 shirts) show as one card, "10 × Shirt". Parts of a garment never stack.
 */
function stackGroups(groups: BoardGroup[]): { g: BoardGroup; count: number }[] {
  const stacks = new Map<string, { g: BoardGroup; count: number }>();
  for (const g of groups) {
    const key = g.isParts
      ? g.key
      : [g.lead.orderId, g.place, g.title, g.lead.overdue ? "late" : "", statusLine(g).text].join("|");
    const hit = stacks.get(key);
    if (hit) hit.count += 1;
    else stacks.set(key, { g, count: 1 });
  }
  return [...stacks.values()];
}

const PART_ORDER = ["UB", "LB", "BD", "WR"];
function partOrder(code?: string) {
  const i = PART_ORDER.indexOf(String(code || "").toUpperCase());
  return i < 0 ? 99 : i;
}

type Linked = { id: string; pinned: boolean } | null;

function FloorCard({
  g,
  count = 1,
  family,
  onFloor,
  linked,
  onLink,
  onOpen
}: {
  g: BoardGroup;
  /** Identical pieces stacked on this card. */
  count?: number;
  family: QueueItem[];
  /** Cards this person's order has on the floor. */
  onFloor: number;
  linked: Linked;
  onLink: (l: Linked) => void;
  onOpen: (orderId: string) => void;
}) {
  const lead = g.lead;
  const orderId = lead.orderId;
  const here = new Set(g.rows.map((r) => r.itemId));
  const lit = Boolean(linked && linked.id === orderId);
  const dim = Boolean(linked && !lit);
  const st = statusLine(g);
  const rush = lead.priority && lead.priority !== "NORMAL";
  const accessory = lead.itemKind === "accessory";

  return (
    <div
      className={clsx(
        "rounded-control border border-l-4 bg-surface shadow-card",
        lead.overdue ? "border-red-200 border-l-red-500" : rush ? "border-line border-l-amber-500" : "border-line border-l-line-strong",
        lit && "ring-2 ring-accent ring-offset-2 ring-offset-canvas",
        dim && "opacity-40"
      )}
    >
      <button type="button" onClick={() => onOpen(orderId)} className="block w-full px-3 py-2.5 text-left">
        {lead.group && (
          <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-ink-faint">{lead.group.name}</p>
        )}
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 truncate text-[15px] font-semibold leading-tight text-ink">{lead.customer?.name || "—"}</p>
          <DuePill g={g} />
        </div>
        <p className="mt-0.5 truncate text-xs text-ink-muted">
          {rush && <span className="mr-1 font-bold text-amber-800">{lead.priority}</span>}
          {count > 1 ? `${count} × ` : ""}
          {typeName(g.title)}
          {accessory && <span className="ml-1 text-[10px] uppercase tracking-wide text-ink-faint">· accessory</span>}
        </p>
        {lead.waitingFor && (
          <p className="mt-1 truncate text-xs font-semibold text-amber-800">
            {t("Waiting for")} {lead.waitingFor}
          </p>
        )}
        {g.isParts && family.length > 0 && (
          <ul className="mt-2 space-y-0.5 rounded bg-canvas px-2 py-1.5" aria-label="Where each part is">
            {family.map((r) => {
              const done = r.readyForAssembly || r.boardStatus === "ready_for_assembly";
              const isHere = here.has(r.itemId);
              const where = done ? "Done ✓" : isHere ? "here" : placeLabel(r.place || "manager");
              return (
                <li key={r.itemId} className="flex items-center gap-1.5 text-[11px]">
                  <span aria-hidden className={clsx("h-2 w-2 shrink-0 rounded-full", stageTone(done ? "done" : r.place).dot)} />
                  <span className={clsx("min-w-0 truncate", isHere ? "font-semibold text-ink" : "text-ink-muted")}>
                    {partNames([r])}
                  </span>
                  <span
                    className={clsx(
                      "ml-auto shrink-0",
                      isHere ? "font-semibold text-accent" : done ? "font-semibold text-emerald-700" : "text-ink-muted"
                    )}
                  >
                    {where}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <p
          className={clsx(
            "mt-2 flex items-baseline gap-1.5 border-t border-line pt-1.5 text-xs",
            st.tone === "accent" ? "font-semibold text-accent" : st.tone === "muted" ? "text-ink-muted" : "text-ink"
          )}
        >
          <span aria-hidden className="shrink-0">{st.icon}</span>
          <span className="min-w-0">{st.text}</span>
        </p>
      </button>
      {onFloor > 1 && (
        <button
          type="button"
          onClick={() => onLink(linked?.pinned && lit ? null : { id: orderId, pinned: true })}
          className="w-full border-t border-line px-3 py-1.5 text-left text-xs font-semibold text-ink-muted hover:bg-canvas hover:text-accent"
          aria-pressed={lit && Boolean(linked?.pinned)}
        >
          {lit && linked?.pinned ? t("✕ Stop showing the order") : `⛓ ${t("Show the whole order ({n})", { n: onFloor })}`}
        </button>
      )}
    </div>
  );
}

/** Where a row is, in words. */
function whereText(r: QueueItem) {
  if (r.place === "done") return "Finished";
  if (r.readyForAssembly || r.boardStatus === "ready_for_assembly") return "Part done ✓";
  if (r.boardStatus === "waiting_parts") return "Made in parts";
  if (r.place === "OFF_SITE") return `Off-site${r.offSiteTrip?.handlerName ? ` · ${r.offSiteTrip.handlerName}` : ""}`;
  const who = r.holder?.name;
  return `${placeLabel(r.place || "manager")}${who ? ` · ${who}` : ""}`;
}

function PlaceDot({ r }: { r: QueueItem }) {
  const done = r.place === "done" || r.readyForAssembly || r.boardStatus === "ready_for_assembly";
  const stage = done ? "done" : r.place || "storage";
  return (
    <span
      aria-hidden
      className={clsx("flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 bg-surface", stageTone(stage).node)}
    >
      <StageIcon stage={stage === "storage" || stage === "ready" || stage === "new" ? "x" : stage} className="h-3.5 w-3.5" />
    </span>
  );
}

/**
 * One person's order as a tree: each garment or accessory, and under a
 * garment made in parts, each part — with where it is now.
 */
function OrderTree({ rows, compact = false }: { rows: QueueItem[]; compact?: boolean }) {
  const top = rows
    .filter((r) => r.itemKind !== "part")
    .sort((a, b) => (a.itemIndex || 0) - (b.itemIndex || 0));
  const partsOf = (id: string) =>
    rows.filter((p) => p.itemKind === "part" && p.parentItemId === id && !p.assembledAt).sort((a, b) => partOrder(a.partCode) - partOrder(b.partCode));
  return (
    <ul className={clsx(compact ? "flex flex-wrap gap-x-6 gap-y-2" : "space-y-2")}>
      {top.map((r) => {
        const parts = partsOf(r.itemId);
        return (
          <li key={r.itemId} className={clsx(!compact && "rounded-control border border-line px-3 py-2")}>
            <div className="flex items-center gap-2 text-sm">
              {!parts.length && <PlaceDot r={r} />}
              <span className="font-semibold text-ink">{typeName(r.clothingType)}</span>
              {r.itemKind === "accessory" && (
                <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-faint">accessory</span>
              )}
              {!compact && <span className="font-mono text-[11px] text-ink-faint">{itemCode(r)}</span>}
              {!parts.length && <span className="ml-auto text-xs text-ink-muted">{whereText(r)}</span>}
            </div>
            {parts.length > 0 && (
              <ul className="mt-1 space-y-1 border-l-2 border-line pl-3">
                {parts.map((p) => (
                  <li key={p.itemId} className="flex items-center gap-2 text-xs">
                    <PlaceDot r={p} />
                    <span className="text-ink">{partNames([p])}</span>
                    <span className="ml-auto text-ink-muted">{whereText(p)}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Tap a card: the whole order, read only. */
function OrderDialog({ rows, onClose, onShow }: { rows: QueueItem[]; onClose: () => void; onShow: (orderId: string) => void }) {
  if (!rows.length) return null;
  const lead = rows[0];
  return (
    <div
      className="overlay-in fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={`${lead.customer?.name || lead.orderId}'s order`}
      onClick={onClose}
    >
      <div className="max-h-[85vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-lg bg-surface p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {lead.group && (
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Group order · {lead.group.name}</p>
            )}
            <h2 className="text-lg font-semibold text-ink">{lead.customer?.name || "—"}</h2>
            <p className="text-xs text-ink-muted">
              {lead.orderId} · {lead.priority !== "NORMAL" ? `${lead.priority} · ` : ""}
              due {formatDate(lead.requiredCompletionDate)} ({daysLabel(lead.daysRemaining, lead.overdue)})
            </p>
          </div>
          <button type="button" onClick={onClose} className="min-h-9 rounded-control px-2 text-ink-muted hover:text-ink" aria-label="Close">
            ✕
          </button>
        </div>
        <OrderTree rows={rows} />
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          <button
            type="button"
            onClick={() => onShow(lead.orderId)}
            className="min-h-10 rounded-control border border-line px-3 text-sm font-medium text-ink hover:bg-canvas"
          >
            ⛓ Show it on the floor
          </button>
          <Link
            to={`/orders/${encodeURIComponent(lead.orderId)}`}
            className="inline-flex min-h-10 items-center rounded-control px-3 text-sm font-semibold text-accent hover:bg-accent-soft"
          >
            Open the order →
          </Link>
          {lead.group && (
            <Link
              to={`/orders/groups/${lead.group._id}`}
              className="inline-flex min-h-10 items-center rounded-control px-3 text-sm font-medium text-ink-muted hover:bg-canvas"
            >
              Group →
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

type WorkerCard = {
  id: string;
  name: string;
  working: BoardGroup[];
  pile: BoardGroup[];
  planned: QueueItem[];
};

/** One card per worker: what they are working on, their pile in order, and what is planned for them next. */
function WorkersView({ groups, items, onOpen }: { groups: BoardGroup[]; items: QueueItem[]; onOpen: (orderId: string) => void }) {
  const cards = new Map<string, WorkerCard>();
  const card = (id: string, name: string) => {
    if (!cards.has(id)) cards.set(id, { id, name, working: [], pile: [], planned: [] });
    return cards.get(id)!;
  };
  for (const g of groups) {
    const held = g.rows.find((r) => r.holder);
    if (!held?.holder) continue;
    const c = card(held.holder._id, held.holder.name);
    if (g.rows.some((r) => r.started)) c.working.push(g);
    else c.pile.push(g);
  }
  for (const it of items) {
    const next = (it.plan || []).find((st) => st.state === "next");
    if (next?.staff && !next.offSite && it.place !== "done") card(next.staff._id, next.staff.name).planned.push(it);
  }
  const pos = (g: BoardGroup) => Math.min(...g.rows.map((r) => r.pilePosition || 99));
  const list = [...cards.values()]
    .map((c) => ({ ...c, pile: c.pile.sort((a, b) => pos(a) - pos(b)) }))
    .sort((a, b) => b.working.length + b.pile.length - (a.working.length + a.pile.length) || a.name.localeCompare(b.name));

  if (!list.length) return <EmptyState title="No one has work yet" body="Garments show here once they are given to a worker." />;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {list.map((c) => (
        <section key={c.id} className="rounded-2xl border border-line bg-surface p-3">
          <div className="flex items-baseline justify-between gap-2 border-b border-line pb-1.5">
            <h2 className="font-semibold text-ink">{c.name}</h2>
            <span className="text-xs text-ink-muted">
              {c.working.length ? t("Working") : t("Free")} · {c.pile.length} in pile
            </span>
          </div>
          <p className="mt-2 text-[10px] font-semibold uppercase tracking-wide text-ink-muted">{t("Working on")}</p>
          {c.working.length ? (
            c.working.map((g) => <WorkerRow key={g.key} g={g} onOpen={onOpen} />)
          ) : (
            <p className="text-xs text-ink-faint">{t("Nothing right now")}</p>
          )}
          {c.pile.length > 0 && (
            <>
              <p className="mt-2 text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                Pile · next one starts when this is done
              </p>
              <ol>
                {c.pile.map((g, i) => (
                  <WorkerRow key={g.key} g={g} n={i + 1} onOpen={onOpen} />
                ))}
              </ol>
            </>
          )}
          {c.planned.length > 0 && (
            <p className="mt-2 text-xs text-ink-muted">
              Planned next: <span className="font-semibold text-ink">{c.planned.length}</span> garment
              {c.planned.length === 1 ? "" : "s"} (not given yet)
            </p>
          )}
        </section>
      ))}
    </div>
  );
}

function WorkerRow({ g, n, onOpen }: { g: BoardGroup; n?: number; onOpen: (orderId: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(g.lead.orderId)}
      className={clsx("flex w-full items-baseline gap-2 py-1 text-left text-sm hover:text-accent", g.lead.overdue && "text-red-700")}
    >
      {n != null && <span className="w-4 shrink-0 text-xs tabular text-ink-faint">{n}.</span>}
      <span className="min-w-0 flex-1 truncate">
        <span className="font-semibold">{g.lead.customer?.name || "—"}</span>{" "}
        <span className="text-xs text-ink-muted">
          {g.title}
          {g.isParts ? ` (${partNames(g.rows)})` : ""} · {placeLabel(g.place)}
        </span>
      </span>
      <span className={clsx("shrink-0 text-xs", g.lead.overdue ? "font-semibold" : "text-ink-muted")}>
        {daysLabel(g.lead.daysRemaining, g.lead.overdue)}
      </span>
    </button>
  );
}
