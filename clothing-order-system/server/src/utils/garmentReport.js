import { bodyFor, boughtAs, chartFor, CHARTS, cutMeters, SIZES } from "./fabric.js";
import { isOutsourcedRoute } from "./offSite.js";
import { isTopLevelItem } from "./productionModel.js";
import { resolveStageSequence } from "./stageSequence.js";
import { shopDate } from "./shopDate.js";

const DAY = 864e5;
const round1 = (n) => Math.round(n * 10) / 10;
const known = (v) => (v && v !== "unspecified" ? String(v).trim() : "");

const KINDS = { dress: "dress", womens_dress: "dress", shirt: "shirt", pants: "trouser", belt: "belt" };
const kindOf = (key) => KINDS[key] || (key.startsWith("netela") ? "netela" : "other");

/** Rows counted by a name, biggest first; "White" and "white" are the same. */
export function tally(rows, key, value = () => 1) {
  const map = new Map();
  for (const r of rows) {
    const name = key(r);
    if (!name) continue;
    const id = String(name).toLowerCase();
    const was = map.get(id) || { name, value: 0 };
    map.set(id, { name: was.name, value: was.value + value(r) });
  }
  return [...map.values()].sort((a, b) => b.value - a.value);
}

/** Every piece in these orders (ready-made batches too), with its kind, size and cloth. */
export async function readPieces(orders, plan) {
  const routes = new Map();
  const route = async (item) => {
    const id = `${item.clothingType}|${item.clothingCode}`;
    if (!routes.has(id)) routes.set(id, await resolveStageSequence(item.clothingType, item.clothingCode));
    return routes.get(id);
  };
  const out = [];
  for (const order of orders) {
    const items = order.items.filter(isTopLevelItem);
    const infos = [];
    for (const item of items) infos.push(await route(item));
    const withDress = infos.some((i) => kindOf(i.key) === "dress");
    items.forEach((item, n) => {
      const info = infos[n];
      const kind = kindOf(info.key);
      const offSite = item.offSiteStages?.length ? item.offSiteStages : info.offSiteStages || [];
      const outsourced = isOutsourcedRoute(info.stageSequence, offSite);
      const bought = boughtAs(info.key, withDress);
      const chart = chartFor(info.key, item.size);
      const cut = cutMeters(item, info, plan);
      // Trousers are made with the maker's cloth and netelas are bought ready.
      const inShopCloth = !outsourced && kind !== "netela";
      out.push({
        item,
        kind,
        chart,
        bought,
        qty: item.quantity || 1,
        at: order.createdAt,
        forStock: order.forStock,
        size: chart ? cut.size : "",
        own: inShopCloth && item.ownFabric,
        shopCloth: inShopCloth && !item.ownFabric,
        meters: inShopCloth && !item.ownFabric ? cut.meters : 0,
        lining: inShopCloth && !item.ownFabric && cut.meters !== null ? cut.lining : 0
      });
    });
  }
  return out;
}

const count = (rows) => rows.reduce((n, p) => n + p.qty, 0);
const metersOf = (rows) => round1(rows.reduce((n, p) => n + (p.meters || 0) * p.qty, 0));
const ofKind = (rows, kind) => rows.filter((p) => p.kind === kind);
export const isGarment = (p) => p.kind !== "belt" && p.kind !== "netela" && p.item.itemKind !== "accessory";

/** The figures compared with the period before, and drawn over time. */
export function headline(orders, pieces) {
  return {
    orders: orders.filter((o) => !o.forStock).length,
    garments: count(pieces.filter(isGarment)),
    dress: count(ofKind(pieces, "dress")),
    shirt: count(ofKind(pieces, "shirt")),
    trouser: count(ofKind(pieces, "trouser")),
    meters: metersOf(pieces)
  };
}

export function garmentSection(pieces) {
  const garments = pieces.filter(isGarment);
  const sizes = Object.keys(CHARTS)
    .map((chart) => {
      const rows = garments.filter((p) => p.chart === chart);
      const ranges = CHARTS[chart].limits
        .map((key) => {
          const values = rows
            .flatMap((p) => Array(p.qty).fill(bodyFor(chart, p.item.measurements)[key]))
            .filter((v) => v !== null)
            .sort((a, b) => a - b);
          return values.length ? { key, from: values[0], middle: values[Math.floor((values.length - 1) / 2)], to: values.at(-1), measured: values.length } : null;
        })
        .filter(Boolean);
      return {
        chart,
        pieces: count(rows),
        sizes: [...SIZES, "custom", ""].map((size) => ({ size, value: count(rows.filter((p) => p.size === size)) })),
        ranges
      };
    })
    .filter((s) => s.pieces);
  const qty = (p) => p.qty;
  return {
    total: count(garments),
    dress: count(ofKind(pieces, "dress")),
    shirt: count(ofKind(pieces, "shirt")),
    trouser: count(ofKind(pieces, "trouser")),
    readyMade: count(garments.filter((p) => p.forStock)),
    byType: tally(pieces, (p) => p.item.clothingType, qty),
    byAudience: tally(garments, (p) => p.item.audience, qty),
    byColor: tally(garments, (p) => known(p.item.color), qty).slice(0, 10),
    sizes
  };
}

export function fabricSection(pieces) {
  const cut = pieces.filter((p) => p.shopCloth);
  const measured = cut.filter((p) => p.meters !== null);
  const byFabric = new Map();
  for (const p of measured) {
    const name = known(p.item.fabricType);
    const id = name.toLowerCase();
    const was = byFabric.get(id) || { name, meters: 0, pieces: 0 };
    byFabric.set(id, { ...was, meters: was.meters + p.meters * p.qty, pieces: was.pieces + p.qty });
  }
  const meters = (kind) => {
    const rows = ofKind(measured, kind);
    return { name: kind, meters: metersOf(rows), pieces: count(rows) };
  };
  return {
    meters: metersOf(measured),
    lining: round1(measured.reduce((n, p) => n + p.lining * p.qty, 0)),
    byFabric: [...byFabric.values()].map((f) => ({ ...f, meters: round1(f.meters) })).sort((a, b) => b.meters - a.meters),
    byKind: ["dress", "shirt", "belt"].map(meters).filter((k) => k.pieces),
    // Cloth that can't be counted yet: no size taken, bigger than XL, or no size table.
    unknown: count(cut.filter((p) => p.meters === null)),
    own: count(pieces.filter((p) => p.own)),
    bought: tally(pieces, (p) => p.bought, (p) => p.qty)
  };
}

/** Cloth cost saved with each garment, and the usual price of each kind. */
export function garmentMoney(pieces) {
  const costed = pieces.filter((p) => p.shopCloth || p.bought).filter((p) => p.item.fabricCost !== null);
  return {
    fabricCost: Math.round(costed.reduce((n, p) => n + p.item.fabricCost * p.qty, 0)),
    averagePrice: tally(pieces.filter((p) => isGarment(p) && p.item.unitPrice > 0), (p) => p.item.clothingType, (p) => p.qty).map(({ name, value }) => {
      const rows = pieces.filter((p) => p.item.unitPrice > 0 && isGarment(p) && p.item.clothingType.toLowerCase() === name.toLowerCase());
      return { name, pieces: value, value: Math.round(rows.reduce((n, p) => n + p.item.unitPrice * p.qty, 0) / value) };
    })
  };
}

/**
 * The period cut into equal steps, empty ones included: days for a month,
 * weeks for four months, then months, then years.
 */
export function timeSteps(fromDay, toDay) {
  const start = new Date(fromDay);
  const end = new Date(toDay);
  const days = Math.round((end - start) / DAY) + 1;
  const by = days <= 31 ? "day" : days <= 124 ? "week" : days <= 1100 ? "month" : "year";
  const steps = [];
  for (let at = start; at <= end; ) {
    steps.push(at.toISOString().slice(0, 10));
    if (by === "day") at = new Date(at.getTime() + DAY);
    else if (by === "week") at = new Date(at.getTime() + 7 * DAY);
    else if (by === "month") at = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
    else at = new Date(Date.UTC(at.getUTCFullYear() + 1, 0, 1));
  }
  /** Which step a moment falls in. */
  const stepOf = (when) => {
    const day = shopDate(when).toISOString().slice(0, 10);
    return steps.findLastIndex((s) => s <= day);
  };
  return { by, steps, stepOf };
}
