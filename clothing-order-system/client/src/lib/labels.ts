import type { Order, OrderItem } from "./types";
import { formatMoney, labelBarcode } from "./format";
import { typeName } from "@/lib/format";

export type LabelKind = "order" | "garment" | "part" | "accessory";

/** One physical sticker. */
export type Label = {
  key: string;
  kind: LabelKind;
  code: string;
  title: string;
  /** Second line: customer, or "of ORD-1002-1 · Dress" for a part. */
  subtitle: string;
  due: string;
  priority: string;
  orderId: string;
  /** Parts only: WR, UB, LB, BD. */
  partCode?: string;
  /** Ready-made stock piece: printed with its price instead of a customer. */
  stock?: boolean;
};

export type GarmentGroup = { label: Label; parts: Label[] };

/** Order → garments (each with its parts) + accessories. */
export type OrderLabels = {
  orderId: string;
  customer: string;
  order: Label;
  garments: GarmentGroup[];
  accessories: Label[];
};

const PART_NAMES: Record<string, string> = {
  WR: "Wrist",
  UB: "Upper body",
  LB: "Lower body",
  BD: "Body"
};

export function partName(code?: string) {
  const c = String(code || "").toUpperCase();
  return PART_NAMES[c] || c || "Part";
}

/** "Women · M · White · 1,800 ETB" — what a shopper needs on a ready-made piece. */
function stockLine(it: OrderItem) {
  const who = it.audience === "men" ? "Men" : it.audience === "women" ? "Women" : it.audience?.startsWith("kids") ? "Kids" : "";
  const price = it.unitPrice ? formatMoney(it.unitPrice) : "";
  return [who, it.color && it.color !== "unspecified" ? it.color : "", price].filter(Boolean).join(" · ");
}

function itemCode(order: Order, it: OrderItem, index: number) {
  return it.labelBarcode || labelBarcode(order.orderId, it.itemIndex || index, it.barcodeValue, it.partCode);
}

export function labelsForOrder(order: Order): OrderLabels {
  const stock = Boolean(order.forStock);
  // A ready-made batch carries its own name (e.g. "3 × Shirt · Men · White").
  const customer = stock ? order.customerName || order.customer?.name || "Ready-made" : order.customerName || order.customer?.name || "—";
  const base = {
    // A stock piece has no customer due date on its sticker.
    due: stock ? "" : order.requiredCompletionDate,
    priority: order.priority || "NORMAL",
    orderId: order.orderId
  };
  const items = order.items || [];
  const top = items.filter((it) => it.itemKind !== "part" && !it.parentItemId);
  const garments: GarmentGroup[] = [];
  const accessories: Label[] = [];

  top.forEach((it, i) => {
    // Made by an outside maker and not back yet: its label is printed on return.
    if (it.awaitingMaker) return;
    const code = itemCode(order, it, i + 1);
    if (!code) return;
    const label: Label = {
      ...base,
      key: it._id || code,
      kind: it.itemKind === "accessory" ? "accessory" : "garment",
      code,
      // A netela's length tells full and short apart at a glance.
      title: it.length === "full" ? `${typeName(it.clothingType)} · Full` : it.length === "short" ? `${typeName(it.clothingType)} · Short` : typeName(it.clothingType),
      // The order's name already says "Sara (Almaz)" when every garment is Sara's.
      subtitle: stock ? stockLine(it) : it.wearerName && !customer.startsWith(`${it.wearerName} (`) ? `${it.wearerName} (${customer})` : customer,
      stock
    };
    if (label.kind === "accessory") {
      accessories.push(label);
      return;
    }
    const parts = items.filter(
      (p) => p.itemKind === "part" && p.parentItemId === it._id && p.printPartLabel !== false
    );
    garments.push({
      label,
      parts: parts
        .map((p, j) => {
          const pc = itemCode(order, p, it.itemIndex || i + 1);
          return {
            ...base,
            key: p._id || pc,
            kind: "part" as const,
            code: pc,
            partCode: String(p.partCode || "").toUpperCase(),
            title: `${partName(p.partCode)} · part ${j + 1} of ${parts.length}`,
            subtitle: `of ${code}`
          };
        })
        .filter((p) => p.code)
    });
  });

  return {
    orderId: order.orderId,
    customer,
    order: {
      ...base,
      key: `order-${order._id}`,
      kind: "order",
      code: order.barcodeValue || order.orderId,
      title: `Order · ${top.length} item${top.length === 1 ? "" : "s"}`,
      subtitle: customer
    },
    garments,
    accessories
  };
}

/** Every sticker of an order, in print order: order, each garment then its parts, accessories. */
/**
 * The labels printed when the order is made. Part labels are NOT among them:
 * a garment is cut whole under its own label, and the part labels go on the
 * cut pieces afterwards (print them with partLabelsFor).
 */
export function flattenOrderLabels(g: OrderLabels): Label[] {
  return [g.order, ...g.garments.map((x) => x.label), ...g.accessories];
}

/** One garment's part labels (printed after it is cut). */
export function partLabelsFor(g: OrderLabels, garmentKey: string): Label[] {
  return g.garments.find((x) => x.label.key === garmentKey)?.parts || [];
}

export type PrintMode = "roll" | "sheet";
const MODE_KEY = "oms.labelPrintMode";

export function savedPrintMode(): PrintMode {
  try {
    return localStorage.getItem(MODE_KEY) === "sheet" ? "sheet" : "roll";
  } catch {
    return "roll";
  }
}

export function savePrintMode(mode: PrintMode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* private mode */
  }
}
