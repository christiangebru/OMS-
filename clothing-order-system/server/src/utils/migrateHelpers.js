import {
  CANONICAL_GARMENT_SEQUENCE,
  SKIP_EMBROIDERY_SEQUENCE
} from "../constants/production.js";

const EMBROIDERY_SEQ = [...CANONICAL_GARMENT_SEQUENCE];
const PLAIN_SEQ = [...SKIP_EMBROIDERY_SEQUENCE];
// Kuchet (fringe twisting, off-site) first, then design, embroidery, finishing.
const NETELA_EMBROIDERED_SEQ = ["FRINGE_TWISTING", "DESIGN", "EMBROIDERY", "FINISHING", "SHOWROOM"];
// A garment made in parts is cut whole; part labels go on the cut pieces.
const CUT_WHOLE = ["SEWING_CUTTING"];

export const DEFAULT_CLOTHING_TYPE_SEEDS = [
  {
    key: "dress",
    label: "Dress · Plain",
    stageSequence: EMBROIDERY_SEQ,
    includesEmbroidery: true,
    itemKind: "garment",
    partCodes: ["WR", "UB", "LB"],
    // In-house embroidery by default; the lower body has no embroidery.
    offSiteStages: [],
    partSkipStages: { WR: CUT_WHOLE, UB: CUT_WHOLE, LB: ["SEWING_CUTTING", "EMBROIDERY"] },
    compactLabel: false,
    measurementProfile: "female"
  },
  {
    key: "womens_dress",
    label: "Dress · Emb",
    stageSequence: EMBROIDERY_SEQ,
    includesEmbroidery: true,
    itemKind: "garment",
    partCodes: ["WR", "UB", "LB"],
    partSkipStages: { WR: CUT_WHOLE, UB: CUT_WHOLE, LB: CUT_WHOLE },
    // Embroidery in-house by default; off-site is optional per garment.
    offSiteStages: [],
    compactLabel: false,
    measurementProfile: "female"
  },
  {
    key: "thobe_embroidered",
    active: false,
    label: "Thobe (embroidered)",
    stageSequence: EMBROIDERY_SEQ,
    includesEmbroidery: true,
    itemKind: "garment",
    partCodes: ["WR", "UB", "LB"],
    partSkipStages: { WR: CUT_WHOLE, UB: CUT_WHOLE, LB: CUT_WHOLE },
    offSiteStages: ["EMBROIDERY"],
    compactLabel: false,
    measurementProfile: "male"
  },
  {
    key: "thobe",
    active: false,
    label: "Thobe",
    stageSequence: PLAIN_SEQ,
    includesEmbroidery: false,
    itemKind: "garment",
    partCodes: ["WR", "UB", "LB"],
    partSkipStages: { WR: CUT_WHOLE, UB: CUT_WHOLE, LB: CUT_WHOLE },
    offSiteStages: [],
    compactLabel: false,
    measurementProfile: "male"
  },
  {
    key: "abaya_embroidered",
    active: false,
    label: "Abaya (embroidered)",
    stageSequence: EMBROIDERY_SEQ,
    includesEmbroidery: true,
    itemKind: "garment",
    partCodes: ["WR", "UB", "LB"],
    partSkipStages: { WR: CUT_WHOLE, UB: CUT_WHOLE, LB: CUT_WHOLE },
    offSiteStages: ["EMBROIDERY"],
    compactLabel: false,
    measurementProfile: "female"
  },
  {
    key: "abaya",
    active: false,
    label: "Abaya",
    stageSequence: PLAIN_SEQ,
    includesEmbroidery: false,
    itemKind: "garment",
    partCodes: ["WR", "UB", "LB"],
    partSkipStages: { WR: CUT_WHOLE, UB: CUT_WHOLE, LB: CUT_WHOLE },
    offSiteStages: [],
    compactLabel: false,
    measurementProfile: "female"
  },
  {
    key: "shirt",
    label: "Shirt",
    stageSequence: EMBROIDERY_SEQ,
    includesEmbroidery: true,
    itemKind: "garment",
    partCodes: ["WR", "BD"],
    // Cut/prepare off-site → back for embroidery → out again to finish → re-enter at finishing.
    offSiteStages: ["SEWING_CUTTING", "FINAL_SEWING"],
    // The whole shirt goes out for cutting; parts split only for design/embroidery.
    partSkipStages: { WR: CUT_WHOLE, BD: CUT_WHOLE },
    compactLabel: false,
    measurementProfile: "male"
  },
  {
    key: "pants",
    label: "Trouser",
    stageSequence: ["SEWING_CUTTING", "FINAL_SEWING", "FINISHING", "SHOWROOM"],
    includesEmbroidery: false,
    itemKind: "garment",
    partCodes: [],
    // Made entirely by an outside maker (own material); comes back complete.
    offSiteStages: ["SEWING_CUTTING", "FINAL_SEWING", "FINISHING"],
    compactLabel: false,
    measurementProfile: "male"
  },
  {
    key: "kids_garment",
    active: false,
    label: "Kids garment",
    stageSequence: PLAIN_SEQ,
    includesEmbroidery: false,
    itemKind: "garment",
    partCodes: ["WR", "BD"],
    partSkipStages: { WR: CUT_WHOLE, BD: CUT_WHOLE },
    offSiteStages: [],
    compactLabel: false,
    measurementProfile: "kids"
  },
  {
    key: "belt",
    label: "Belt",
    // Same steps as the dress: cut & sew, design, embroidery, final sewing, finishing.
    stageSequence: EMBROIDERY_SEQ,
    includesEmbroidery: true,
    itemKind: "accessory",
    partCodes: [],
    offSiteStages: [],
    compactLabel: true,
    measurementProfile: "none"
  },
  {
    key: "tiara_crown",
    active: false,
    label: "Tiara / crown",
    stageSequence: ["FINISHING", "SHOWROOM"],
    includesEmbroidery: false,
    itemKind: "accessory",
    partCodes: [],
    offSiteStages: [],
    compactLabel: true,
    measurementProfile: "none"
  },
  // Netela: plain fabric bought, out first for fringe twisting (kuchet), then
  // designed, embroidered and finished in-house.
  {
    key: "netela",
    label: "Netela · Emb",
    stageSequence: NETELA_EMBROIDERED_SEQ,
    includesEmbroidery: true,
    itemKind: "accessory",
    partCodes: [],
    offSiteStages: ["FRINGE_TWISTING"],
    compactLabel: true,
    measurementProfile: "none"
  },
  // Tilet fabric (woven border, matches the dress): out for kuchet, then finishing.
  {
    key: "netela_tilet",
    label: "Netela · Tilet",
    stageSequence: ["FRINGE_TWISTING", "FINISHING", "SHOWROOM"],
    includesEmbroidery: false,
    itemKind: "accessory",
    partCodes: [],
    offSiteStages: ["FRINGE_TWISTING"],
    compactLabel: true,
    measurementProfile: "none"
  },
  // Plain tilet with a design embroidered on top: same route as embroidered.
  {
    key: "netela_tilet_embroidered",
    label: "Netela · Tilet Emb",
    stageSequence: NETELA_EMBROIDERED_SEQ,
    includesEmbroidery: true,
    itemKind: "accessory",
    partCodes: [],
    offSiteStages: ["FRINGE_TWISTING"],
    compactLabel: true,
    measurementProfile: "none"
  }
];

export function normalizePhone(phone) {
  return String(phone || "")
    .replace(/[^\d+]/g, "")
    .trim();
}

/**
 * The spellings one Ethiopian mobile number is typed as (0911…, +251911…,
 * 251911…, 911…), so a customer is found however it was saved.
 */
export function phoneVariants(phone) {
  const clean = normalizePhone(phone);
  const local = clean.match(/^(?:\+?251|0)?([79]\d{8})$/)?.[1];
  return local ? [...new Set([clean, `0${local}`, `+251${local}`, `251${local}`, local])] : [clean];
}
