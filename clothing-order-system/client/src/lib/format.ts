import { t, dateLocale } from "@/lib/i18n";
/** Customer orders are ORD-1001; ready-made batches for the shop are RMD-1002. */
export function shortOrderId(id?: string | null) {
  if (!id) return "—";
  if (/^(ORD|RMD)-\d+$/i.test(id)) return id.toUpperCase();
  const tail = id.replace(/^ORD-/i, "").replace(/-/g, "");
  return `ORD-${tail.slice(-4).toUpperCase()}`;
}

/** Printed / spoken garment barcode. Never a UUID, CUID, or ITM-* blob. */
export function labelBarcode(orderId?: string | null, index = 1, stored?: string | null, partCode?: string | null) {
  const n = Math.max(1, Number(index) || 1);
  if (stored && /^(ORD|RMD)-\d+-\d+-[A-Z]{2,4}$/i.test(stored)) return stored.toUpperCase();
  if (stored && /^(ORD|RMD)-\d+-\d+$/i.test(stored) && !partCode) return stored.toUpperCase();
  const seq = String(orderId || "").match(/^(ORD|RMD)-(\d+)$/i);
  const base = seq ? `${seq[1].toUpperCase()}-${seq[2]}-${n}` : `${shortOrderId(orderId)}-${n}`;
  const code = partCode ? String(partCode).toUpperCase() : "";
  return code ? `${base}-${code}` : base;
}

export function formatDuration(ms?: number | null) {
  if (ms == null || Number.isNaN(ms)) return "—";
  const mins = Math.max(0, Math.round(ms / 60000));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function formatDate(value?: string | Date | null, withTime = false) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return withTime
    ? d.toLocaleString(dateLocale, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      })
    : d.toLocaleDateString(dateLocale, { month: "short", day: "numeric", year: "numeric" });
}

/** Whole birr with the currency: 18,500 ETB. */
export function formatMoney(n?: number | null) {
  const v = Math.round(Number(n) || 0);
  return `${v.toLocaleString("en-US")} ETB`;
}

export function daysLabel(daysRemaining?: number | null, overdue?: boolean) {
  if (daysRemaining == null) return "—";
  if (overdue || daysRemaining < 0) return t("{n}d overdue", { n: Math.abs(Math.ceil(daysRemaining)) });
  if (daysRemaining < 1) return t("Due today");
  return t("{n}d left", { n: Math.ceil(daysRemaining) });
}

export function boardStatusLabel(status?: string | null) {
  switch (status) {
    case "waiting":
    case "unassigned":
      return "Unassigned";
    case "assigned":
    case "received":
    case "distributed":
    case "handed_over":
      return "Assigned · scan in";
    case "to_send":
      return "To send off-site";
    case "waiting_parts":
      return "Waiting for parts";
    case "off_site":
      return "Off-site";
    case "in_progress":
      return "Checked in";
    case "idle":
      return "Available";
    default:
      return status || "—";
  }
}

/** Four plain words for an order: each garment's own step shows the detail. */
export function productionStatusLabel(status?: string | null) {
  switch (status) {
    case "pending":
      return "Not started";
    case "cutting":
    case "stitching":
    case "finishing":
      return "In production";
    case "completed":
    case "ready_to_pack":
      return "Ready";
    case "ready_for_pickup":
      return "Ready · packed";
    case "delivered":
      return "Delivered";
    default:
      return status ? String(status).replace(/_/g, " ") : "—";
  }
}

export function stageLabel(stage: string) {
  const map: Record<string, string> = {
    RECEIVED: "Received",
    SEWING_CUTTING: "Sewing & cutting",
    CUTTING: "Sewing & cutting",
    SEWING: "Sewing & cutting",
    DESIGN: "Design",
    EMBROIDERY: "Embroidery",
    FINAL_SEWING: "Final sewing",
    FINISHING: "Finishing",
    FRINGE_TWISTING: "Fringe twisting (kuchet)",
    OFF_SITE: "Off-site",
    SHOWROOM: "Showroom",
    READY: "Showroom",
    PACKAGING: "Packing",
    DELIVERED: "Pickup / delivery"
  };
  if (map[stage]) return t(map[stage]);
  return String(stage || "")
    .toLowerCase()
    .replace(/_/g, " ");
}

export function handoverLabel(status?: string | null) {
  switch (status) {
    case "assigned":
      return "Assigned";
    case "handed_over":
      return "Handed over";
    case "received":
      return "Received";
    default:
      return null;
  }
}

/**
 * Short, readable names for garment types, used on screens and printed labels.
 * Display only: the stored name stays as it is, so routes and old orders keep working.
 * Keep in step with server/src/utils/typeNames.js.
 */
const TYPE_NAMES: Record<string, string> = {
  "dress · emb": "Emb. dress",
  "dress · plain": "Plain dress",
  "netela · emb": "Emb. netela",
  "netela · tilet": "Tilet netela",
  "netela · tilet emb": "Emb. tilet netela"
};
export function typeName(name?: string | null) {
  if (!name) return "";
  return t(TYPE_NAMES[name.trim().toLowerCase()] || name);
}
