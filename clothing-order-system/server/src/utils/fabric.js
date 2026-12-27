/**
 * Fabric by the meter. A customer falls in one size (S–XL); the cutter takes the
 * pre-cut length for that size. Trousers are made outside with the maker's own
 * cloth, and netelas are bought ready, so neither is measured in meters.
 * Only two netelas are bought: plain menen and tilet. Any embroidery is done in the shop.
 * A tilet netela ordered with a dress comes with the dress's tilet, so it isn't bought again.
 */
export const FABRICS = ["Menen (cotton)", "Wool"];
export const SIZES = ["S", "M", "L", "XL"];

/** Columns of each size chart: what is checked, then what is cut. */
export const CHARTS = {
  womens_dress: { label: "Women's dress", limits: ["breast", "waist", "length"], cuts: ["meters", "lining"] },
  mens_shirt: { label: "Men's shirt", limits: ["chest", "waist", "length"], cuts: ["meters"] },
  girls_dress: { label: "Girls' dress", limits: ["breast", "waist", "length"], cuts: ["meters", "lining"] },
  boys_shirt: { label: "Boys' shirt", limits: ["chest", "waist", "length"], cuts: ["meters"] }
};

export const BOUGHT = ["netela", "netela_tilet"];
export const BOUGHT_LABELS = { netela: "Plain menen netela", netela_tilet: "Tilet netela (without a dress)" };
/** An embroidered tilet netela starts as a bought tilet netela. */
const BOUGHT_AS = { netela_tilet_embroidered: "netela_tilet" };

const rows = (keys, values) => SIZES.map((size, i) => ({ size, ...Object.fromEntries(keys.map((k, j) => [k, values[i][j]])) }));
const DRESS = ["breast", "waist", "length", "meters", "lining"];
const SHIRT = ["chest", "waist", "length", "meters"];

/** Starting figures (150 cm rolls) until the owner changes them. Prices start empty. */
export const DEFAULT_PLAN = {
  prices: { "Menen (cotton)": null, Wool: null, lining: null },
  charts: {
    womens_dress: rows(DRESS, [[88, 72, 142, 3, 2.5], [96, 80, 147, 3.25, 2.75], [104, 88, 152, 3.5, 3], [114, 98, 158, 4, 3.5]]),
    mens_shirt: rows(SHIRT, [[94, 80, 72, 1.7], [102, 88, 76, 1.85], [110, 96, 80, 2], [118, 106, 84, 2.25]]),
    girls_dress: rows(DRESS, [[58, 56, 80, 1.5, 1.2], [66, 62, 97, 2, 1.6], [74, 66, 110, 2.4, 2], [82, 70, 125, 2.8, 2.4]]),
    boys_shirt: rows(SHIRT, [[58, 56, 45, 0.9], [66, 62, 55, 1.1], [74, 66, 62, 1.3], [82, 70, 68, 1.5]])
  },
  beltMeters: 0.2,
  bought: Object.fromEntries(BOUGHT.map((k) => [k, null]))
};

/** A number of zero or more, else the fallback. */
const amount = (v, fallback) => (v === "" || v === null ? null : Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : fallback);

/** A saved (or submitted) plan on top of the defaults, keeping only known, sane values. */
export function mergePlan(saved) {
  const s = saved && typeof saved === "object" ? saved : {};
  const pick = (from, base) => Object.fromEntries(Object.entries(base).map(([k, v]) => [k, from?.[k] === undefined ? v : amount(from[k], v)]));
  const charts = Object.fromEntries(
    Object.entries(DEFAULT_PLAN.charts).map(([name, base]) => [
      name,
      base.map((row) => {
        const { size, ...values } = row;
        return { size, ...pick((s.charts?.[name] || []).find((r) => r?.size === size), values) };
      })
    ])
  );
  return {
    prices: pick(s.prices, DEFAULT_PLAN.prices),
    charts,
    beltMeters: s.beltMeters === undefined ? DEFAULT_PLAN.beltMeters : amount(s.beltMeters, DEFAULT_PLAN.beltMeters),
    bought: pick(s.bought, DEFAULT_PLAN.bought)
  };
}

export function chartFor(key, size) {
  const kid = size === "kids" || size === "baby";
  if (key === "dress" || key === "womens_dress") return kid ? "girls_dress" : "womens_dress";
  if (key === "shirt") return kid ? "boys_shirt" : "mens_shirt";
  return null;
}

/** The measurements a size is picked from. */
export function bodyFor(chart, measurements) {
  const m = measurements || {};
  const n = (v) => (Number(v) > 0 ? Number(v) : null);
  const dress = chart.endsWith("dress");
  const both = n(m.bodiceLength) && n(m.skirtLength) ? n(m.bodiceLength) + n(m.skirtLength) : null;
  return {
    breast: n(m.breast) ?? n(m.chest),
    chest: n(m.chest) ?? n(m.breast),
    waist: n(m.waist),
    length: dress ? (both ?? n(m.height)) : n(m.height)
  };
}

/** Smallest size that fits every measurement taken; "custom" above XL; "" when too little is measured. */
export function autoSize(chart, measurements, plan) {
  const body = bodyFor(chart, measurements);
  const [girth, ...others] = CHARTS[chart].limits;
  if (body[girth] === null || body.length === null) return "";
  const fits = plan.charts[chart].find((row) => [girth, ...others].every((k) => body[k] === null || body[k] <= row[k]));
  return fits ? fits.size : "custom";
}

/** The pre-cut size the cutter takes for this garment, or "" if it has none. */
export function cutSize(item, key, plan) {
  const chart = chartFor(key, item.size);
  if (!chart) return "";
  if (SIZES.includes(item.fabricSize) || item.fabricSize === "custom") return item.fabricSize;
  return autoSize(chart, item.measurements, plan);
}

/** What is cut for one piece, before any price: size, meters of cloth and of geber (lining). */
export function cutMeters(item, info, plan) {
  if (info.key === "belt") return { size: "", meters: plan.beltMeters, lining: 0 };
  const chart = chartFor(info.key, item.size);
  if (!chart) return { size: "", meters: null, lining: 0, missing: `No fabric meters are set up for ${info.label}` };
  const size = cutSize(item, info.key, plan);
  if (!size) return { size, meters: null, lining: 0, missing: "Take the chest or breast and length measurements, or choose a size" };
  if (size === "custom") {
    const meters = Number(item.fabricMeters) > 0 ? Number(item.fabricMeters) : null;
    // A custom cut needs as much geber as cloth.
    const lining = CHARTS[chart].cuts.includes("lining") ? meters || 0 : 0;
    return meters === null ? { size, meters, lining, missing: "Bigger than XL: type the meters for this cut" } : { size, meters, lining };
  }
  const row = plan.charts[chart].find((r) => r.size === size);
  return { size, meters: row.meters, lining: row.lining ?? 0, ...(row.meters === null && { missing: `No meters set for size ${size}` }) };
}

/** The bought netela this piece starts as, or "" if it is cut in the shop or comes with the dress. */
export function boughtAs(key, withDress = false) {
  const bought = BOUGHT_AS[key] ?? key;
  return BOUGHT.includes(bought) && !(withDress && bought === "netela_tilet") ? bought : "";
}

/** Fabric for one piece: cost (null if something is missing), size, meters and what is missing. */
export function fabricFor(item, info, plan, { outsourced = false, withDress = false } = {}) {
  const sized = !outsourced && Boolean(chartFor(info.key, item.size));
  const none = { cost: 0, size: "", sized, meters: null, missing: [] };
  const fail = (why, extra = {}) => ({ ...none, ...extra, cost: null, missing: [why] });
  // Nor is the customer's own cloth charged.
  if (outsourced || item.ownFabric) return none;
  if (BOUGHT.includes(BOUGHT_AS[info.key] ?? info.key)) {
    const bought = boughtAs(info.key, withDress);
    if (!bought) return none;
    const price = plan.bought[bought];
    return price === null ? fail(`No buying price for ${BOUGHT_LABELS[bought]}`) : { ...none, cost: price };
  }

  const { size, meters, lining, missing } = cutMeters(item, info, plan);
  if (missing) return fail(missing, size ? { size } : {});
  const price = plan.prices[item.fabricType] ?? null;
  if (meters === null) return fail(`No meters set for size ${size}`, { size });
  if (price === null) return fail(`No price per meter for ${item.fabricType || "this fabric"}`, { size, meters });
  if (lining && plan.prices.lining === null) return fail("No price per meter for geber", { size, meters });
  const cost = Math.round((meters * price + lining * (plan.prices.lining || 0)) * 100) / 100;
  return { cost, size, sized, meters, missing: [] };
}
