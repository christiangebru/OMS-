import { prisma } from "../db/prisma.js";
import { DEFAULT_TENANT_ID } from "../config/tenant.js";
import { resolveStageSequence } from "./stageSequence.js";
import { isOutsourcedRoute, offSiteWindows } from "./offSite.js";
import { fabricFor, mergePlan } from "./fabric.js";
import { canonicalStage } from "./productionModel.js";
import { PAY_LEVELS, num, priceListOn, priceWork, round2, sewingPayStage } from "./payroll.js";

/**
 * Price estimator: (workshop pay + fabric + general amount) × margin.
 * "lowest" is that; "price" is what the customer is first shown, with room for
 * the largest discount on top. Every worked-out figure is a whole hundred.
 */
export const MAX_DISCOUNT_PERCENT = 13;
export const MAX_DISCOUNT_AMOUNT = 4000;

export const up100 = (n) => Math.ceil(round2(n) / 100) * 100;
export const near100 = (n) => Math.round(round2(n) / 100) * 100;

export async function loadPricing(client = prisma) {
  const tenantId = DEFAULT_TENANT_ID;
  const [settings, list] = await Promise.all([
    client.pricingSettings.findUnique({ where: { tenantId } }),
    priceListOn(new Date(), client)
  ]);
  return { settings, plan: mergePlan(settings?.fabric), list };
}

const canon = (s) => canonicalStage(s) || s;

/** Workshop pay for one piece, from the payroll price list. */
async function labour(item, info, list) {
  const lines = [];
  const missing = [];
  const garment = { ...item, quantity: 1 };
  const add = (label, p) => {
    if (p.missing) {
      // Plain words for the user, not type keys and stage codes.
      missing.push(
        p.missing
          .replace(info.key, info.label)
          .replace(/[A-Z]+(_[A-Z]+)+/g, (m) => m.replace(/_/g, " ").toLowerCase())
      );
    }
    else lines.push({ label, amount: p.amount });
  };
  const offSite = item.offSiteStages?.length ? item.offSiteStages : info.offSiteStages || [];
  const windows = offSiteWindows(info.stageSequence, offSite);
  const away = new Set(windows.flatMap((w) => w.stages.map(canon)));
  const inShop = info.stageSequence.filter((s) => !away.has(canon(s)));

  for (const w of windows) {
    const work = w.stages.map(canon).join("+");
    add("Outside work", priceWork({ kind: "offsite", list, garment, typeKey: info.key, work }));
  }
  // Only an order that names an embroidery type is costed for embroidery (a plain dress has none).
  const embroidered = !away.has("EMBROIDERY") && Boolean(item.embroideryType);
  if (embroidered) add("Embroidery", priceWork({ kind: "embroidery", list, garment, typeKey: info.key }));
  // The design fee comes out of an in-shop embroiderer's pay; otherwise the shop pays it.
  if (!embroidered && inShop.map(canon).includes("DESIGN")) {
    add("Design", priceWork({ kind: "design", list, garment, typeKey: info.key }));
  }
  if (sewingPayStage(inShop)) {
    // The sewer isn't known yet: take the dearest level so the order isn't underpriced.
    const levels = PAY_LEVELS.map((payLevel) => priceWork({ kind: "sewing", list, garment, typeKey: info.key, payLevel }));
    const priced = levels.filter((p) => !p.missing);
    if (priced.length) lines.push({ label: "Sewing", amount: Math.max(...priced.map((p) => p.amount)) });
    else missing.push(levels[levels.length - 1].missing.replace(/, level \w/, ""));
  }
  return { lines, missing };
}

/**
 * One garment. `ownFabric` is a fabric cost typed on the order; anyone but the
 * owner can only raise it above the list.
 */
export async function estimateGarment(item, pricing, { owner = false, labourIncluded = false, withDress = false } = {}) {
  const { settings, plan, list } = pricing;
  if (!settings) return null;
  const info = await resolveStageSequence(item.clothingType, item.clothingCode, item.skipStages);
  // A belt or netela ordered with a garment is not paid on its own (see payroll), so it adds no labour.
  const { lines, missing } = labourIncluded ? { lines: [], missing: [] } : await labour(item, info, list);

  const offSite = item.offSiteStages?.length ? item.offSiteStages : info.offSiteStages || [];
  const cloth = fabricFor(item, info, plan, { outsourced: isOutsourcedRoute(info.stageSequence, offSite), withDress });
  const listed = cloth.cost;
  const typed = item.fabricCost === undefined || item.fabricCost === null || item.fabricCost === "" ? null : Math.max(0, num(item.fabricCost));
  const fabricCost = item.ownFabric ? 0 : typed === null ? listed : owner || listed === null ? typed : Math.max(typed, listed);
  // A typed cost stands in for whatever the fabric table is missing.
  if (fabricCost === null) missing.push(...cloth.missing);
  const cut = { size: cloth.size, sized: cloth.sized, meters: cloth.meters };

  if (missing.length) return { ...cut, fabricCost, lowest: null, price: null, missing, breakdown: null };
  const cost = round2(lines.reduce((s, l) => s + l.amount, 0) + fabricCost + settings.generalAmount);
  const lowest = up100(cost * (1 + settings.marginPercent / 100));
  const price = up100(lowest / (1 - MAX_DISCOUNT_PERCENT / 100));
  return {
    ...cut,
    fabricCost,
    lowest,
    price,
    missing: [],
    breakdown: {
      lines: [...lines, { label: "Fabric", amount: fabricCost }, { label: "General", amount: settings.generalAmount }],
      cost,
      marginPercent: settings.marginPercent
    }
  };
}

/** The room on top of the lowest prices never exceeds the discount ceiling for one order. */
export function capRoom(garments, quantities) {
  const room = garments.reduce((s, g, i) => s + (g?.price != null ? (g.price - g.lowest) * quantities[i] : 0), 0);
  if (room <= MAX_DISCOUNT_AMOUNT) return garments;
  const share = MAX_DISCOUNT_AMOUNT / room;
  return garments.map((g) => (g?.price != null ? { ...g, price: up100(g.lowest + (g.price - g.lowest) * share) } : g));
}

export async function estimateOrder(items, pricing, opts) {
  const out = [];
  const hasGarment = items.some((it) => it.itemKind !== "accessory");
  const keys = await Promise.all(items.map(async (it) => (await resolveStageSequence(it.clothingType, it.clothingCode)).key));
  const withDress = keys.some((key) => key === "dress" || key === "womens_dress");
  for (const it of items) {
    out.push(await estimateGarment(it, pricing, { ...opts, withDress, labourIncluded: hasGarment && it.itemKind === "accessory" }));
  }
  return capRoom(out, items.map((it) => Math.max(1, Number(it.quantity) || 1)));
}

/** An earlier customer order that is fully paid. */
export async function isReturningCustomer(customerId, client = prisma) {
  if (!customerId) return false;
  const orders = await client.order.findMany({
    where: { customerId, forStock: false, totalAgreedPrice: { gt: 0 } },
    select: { totalAgreedPrice: true, depositPaid: true }
  });
  return orders.some((o) => o.depositPaid >= o.totalAgreedPrice - 0.01);
}

/**
 * The one-button discount. `items` carry the price being charged (unitPrice);
 * `garments` are their estimates. Never takes an estimated garment below its
 * lowest price.
 */
export function orderDiscount({ items, garments, returning, groupOrder, deposit, priority }) {
  const qty = items.map((it) => Math.max(1, Number(it.quantity) || 1));
  const total = round2(items.reduce((s, it, i) => s + num(it.unitPrice) * qty[i], 0));
  const none = (note) => ({ total, percent: 0, amount: 0, payable: total, reasons: [], note });
  if (!total) return none("Set a price first");
  if (priority === "RUSH") return none("Rush orders get no discount");

  const pieces = items.reduce((s, it, i) => s + (it.itemKind === "accessory" ? 0 : qty[i]), 0);
  const rules = [];
  if (returning) rules.push([5, "Returning customer"]);
  if (groupOrder) rules.push([5, "Group order"]);
  else if (pieces >= 6) rules.push([5, "6 or more garments"]);
  else if (pieces >= 3) rules.push([3, "3 to 5 garments"]);
  if (num(deposit) >= total / 2) rules.push([3, "Half or more paid as deposit"]);
  const percent = Math.min(MAX_DISCOUNT_PERCENT, rules.reduce((s, [p]) => s + p, 0));
  if (!percent) return none("No discount applies: new customer, fewer than 3 garments, deposit under half");

  const floor = items.reduce((s, it, i) => {
    const price = num(it.unitPrice);
    const lowest = garments[i]?.lowest ?? up100(price * (1 - MAX_DISCOUNT_PERCENT / 100));
    return s + Math.min(price, lowest) * qty[i];
  }, 0);
  const target = total - Math.min((total * percent) / 100, MAX_DISCOUNT_AMOUNT);
  // Rounded to the nearest hundred, but never past the ceiling or under the lowest prices.
  const payable = Math.min(total, Math.max(near100(target), floor, total - MAX_DISCOUNT_AMOUNT));
  const amount = round2(total - payable);
  if (!amount) return none("Already at the lowest price");
  return { total, percent, amount, payable, reasons: rules.map(([p, why]) => `${why} (${p}%)`), note: "" };
}
