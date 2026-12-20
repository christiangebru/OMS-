import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/payments";
import { ColorPick } from "@/components/ColorPick";
import { TiletFields, canHaveTilet } from "@/components/TiletFields";
import { EmbroiderySpecsFields, isNetelaItem, typeHasEmbroidery, type EmbroiderySpecs } from "@/components/EmbroiderySpecs";
import { useAuth } from "@/context/AuthContext";
import { canSeeMoney } from "@/lib/roles";
import { newRequestId } from "@/lib/requestId";
import { clearOrderDraft, loadOrderDraft, saveOrderDraft } from "@/lib/orderDraft";
import { useEffect, useMemo, useState, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { apiJson, ApiError, balanceRemaining } from "@/lib/api";
import type {
  ClothingAudience,
  ClothingTypeConfig,
  Customer,
  HandType,
  ItemKind,
  ItemSetChoice,
  NeckType,
  Order,
  OrderGroup,
  OrderItem,
  OrderItemImage,
  OrderPriority,
  SizeCategory
} from "@/lib/types";
import { CustomerPicker } from "@/components/CustomerPicker";
import { ClothingTypePicker } from "@/components/ClothingTypePicker";
import { ImageGalleryUploader } from "@/components/ImageGalleryUploader";
import { SpecSheet } from "@/components/SpecSheet";
import { PageHeader, ErrorState, EmptyState } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import {
  groupsForScope,
  itemGenderToCategory,
  valuesToCustomerMeasurementBody,
  knownMeasurements,
  itemMeasureValues,
  cleanNumber,
  valuesToItemMeasurements,
  type MeasurementCategory,
  type MeasureScope
} from "@/lib/measurementSchema";
import {
  CLOTHING_AUDIENCE_OPTIONS,
  FEMALE_ACCESSORY_OPTIONS,
  NETELA_KEYS,
  type AccessoryKey,
  MALE_SET_OPTIONS,
  audienceItemGender,
  audienceMeasureCategory,
  audienceShortLabel,
  audienceSize,
  isFemaleAudience,
  isMaleAudience,
  maleSetHelper,
  measureScopeForSet
} from "@/lib/clothingAudience";
import { formatMoney } from "@/lib/format";
import { formatDate } from "@/lib/format";
import { useToast } from "@/context/ToastContext";
import clsx from "clsx";
import { typeName } from "@/lib/format";
import { GarmentPrice, type PriceQuote } from "@/components/GarmentPrice";
import { publicImageUrl } from "@/lib/imageUrl";
import { apiBaseUrl } from "@/lib/api";

type Phase = "customer" | "garments" | "edit" | "schedule" | "review";
type EditStep = 0 | 1 | 2 | 3 | 4;
type GarmentWizard = "list" | "category" | "options";

type Draft = {
  key: string;
  clothingType: string;
  clothingCode: string;
  fabricType: string;
  color: string;
  innerFabricColor: string;
  ownFabric?: boolean;
  tiletColor?: string;
  tiletPattern?: string;
  /** Netela only: full length or short. */
  length: "" | "full" | "short";
  notes: string;
  /** Family member who wears it. Unset = the order's "for" name; "" = the customer. */
  wearerName?: string;
  neckType: NeckType;
  handType: HandType;
  size: SizeCategory;
  images: OrderItemImage[];
  productionDays: number;
  unitPrice: number;
  /** Ready-made stock only: how many identical pieces (each gets its own label). */
  pieces?: number;
  difficultyLevel: number;
  category: MeasurementCategory;
  measureValues: Record<string, string>;
  /** Date of the earlier measurements filled in automatically. */
  filledFrom?: string;
  /** Typed on the last step when this piece's fabric costs something else. */
  fabricCost?: number | null;
  fabricSize?: string;
  fabricMeters?: number | null;
  /** The price was typed by hand, so the estimate no longer replaces it. */
  priceTouched?: boolean;
  copiedFromPrevious?: boolean;
  /** Copied from another person's order in the same group (same design). */
  fromGroup?: boolean;
  selectedPartCodes?: string[];
  audience?: ClothingAudience;
  setChoice?: ItemSetChoice;
  measureScope?: MeasureScope;
  itemKind?: ItemKind;
} & EmbroiderySpecs;

const EDIT_LABELS = ["Type", "Reuse", "Fit", "Specs", "Photos"];
const LAST_EDIT_STEP: EditStep = 4;

/** Habesha garments use two fabrics; colours are a short fixed list. */
const FABRIC_OPTIONS = ["Menen (cotton)", "Wool"];
const COLOR_OPTIONS = ["White", "Beige", "Black", "Brown"];
/** Inner fabric (Geber) colour. */
const GEBER_OPTIONS = ["Beige", "White"];

/** Garment types offered for women / girls: active, not an accessory, female fit. */
function femaleGarmentTypes(types: ClothingTypeConfig[]) {
  return types.filter(
    (t) => t.active !== false && t.itemKind !== "accessory" && t.measurementProfile === "female"
  );
}

/** Netela comes full length or short; the customer picks one. */
const NETELA_LENGTHS: Array<{ id: "full" | "short"; label: string }> = [
  { id: "full", label: "Full length" },
  { id: "short", label: "Short" }
];

function isNetela(d: { clothingCode?: string }) {
  return NETELA_KEYS.includes(String(d.clothingCode || "").toLowerCase() as AccessoryKey);
}

function newKey() {
  return `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function emptyDraft(): Draft {
  return {
    key: newKey(),
    clothingType: "",
    clothingCode: "",
    fabricType: "",
    color: "",
    innerFabricColor: "",
    length: "",
    notes: "",
    neckType: "oval",
    handType: "normal",
    size: "adult",
    images: [],
    productionDays: 3,
    unitPrice: 0,
    difficultyLevel: 3,
    category: "male",
    measureValues: {},
    measureScope: "all",
    itemKind: "garment"
  };
}

function draftFromType(
  types: ClothingTypeConfig[],
  key: "shirt" | "pants" | AccessoryKey,
  audience: ClothingAudience,
  setChoice: ItemSetChoice
): Draft {
  const t = types.find((c) => c.key === key);
  const fallback =
    key === "shirt"
      ? "Shirt"
      : key === "pants"
        ? "Trouser"
        : FEMALE_ACCESSORY_OPTIONS.find((o) => o.id === key)?.label || "Netela";
  const accessory = t?.itemKind === "accessory" || key === "belt" || NETELA_KEYS.includes(key as AccessoryKey);
  const scope = accessory
    ? "none"
    : setChoice === "both"
      ? key === "shirt"
        ? "upper"
        : "lower"
      : measureScopeForSet(setChoice);
  return {
    ...emptyDraft(),
    clothingType: t?.label || fallback,
    clothingCode: (t?.key || key).toUpperCase(),
    category: audienceMeasureCategory(audience),
    size: audienceSize(audience),
    audience,
    setChoice,
    measureScope: scope,
    itemKind: accessory ? "accessory" : "garment"
  };
}

function draftFromItem(src: OrderItem, category?: MeasurementCategory): Draft {
  const audience = (src.audience || undefined) as ClothingAudience | undefined;
  const cat =
    category ||
    (audience ? audienceMeasureCategory(audience) : itemGenderToCategory(src.measurements?.gender, src.size));
  const setChoice = (src.setChoice || undefined) as ItemSetChoice | undefined;
  return {
    key: newKey(),
    clothingType: src.clothingType,
    clothingCode: src.clothingCode,
    fabricType: src.fabricType,
    color: src.color,
    innerFabricColor: src.innerFabricColor || "",
    tiletColor: src.tiletColor || "",
    tiletPattern: src.tiletPattern || "",
    length: src.length || "",
    notes: src.notes,
    neckType: src.neckType,
    handType: src.handType,
    size: src.size,
    images: [],
    productionDays: src.productionDays || 3,
    unitPrice: src.unitPrice || 0,
    difficultyLevel: src.difficultyLevel || 3,
    category: cat,
    measureValues: itemMeasureValues((src.measurements || {}) as Record<string, unknown>),
    audience,
    setChoice,
    measureScope: src.itemKind === "accessory" ? "none" : measureScopeForSet(setChoice),
    itemKind: src.itemKind === "accessory" ? "accessory" : "garment",
    embroideryType: src.embroideryType || "",
    embroideryWidthCm: src.embroideryWidthCm ?? null,
    embroideryLengthCm: src.embroideryLengthCm ?? null,
    embroideryDensity: src.embroideryDensity || ""
  };
}

/**
 * The same design for the next person in a group: garment, fabric, colours,
 * neck, sleeve, length, notes, design photos and price are copied; the
 * measurements are this person's own, so they start empty.
 */
function designFromItem(src: OrderItem): Draft {
  return {
    ...draftFromItem(src),
    measureValues: {},
    images: (src.images || []).map((img) => ({
      imageUrl: img.imageUrl,
      caption: img.caption || "",
      category: img.category || "other"
    })),
    copiedFromPrevious: false,
    fromGroup: true,
    selectedPartCodes: []
  };
}

/** Garments and accessories of an order (not part rows). */
function designItems(order: Order): OrderItem[] {
  return (order.items || []).filter((it) => it.itemKind !== "part");
}

function personName(order: Order) {
  return order.customer?.name || order.customerName || "Customer";
}

function toPayloadItem(d: Draft) {
  const accessory = d.itemKind === "accessory";
  const measurements =
    accessory || d.measureScope === "none"
      ? undefined
      : {
          ...valuesToItemMeasurements(d.category, d.measureValues),
          ...(d.audience ? { gender: audienceItemGender(d.audience) } : {})
        };
  const size = d.audience
    ? audienceSize(d.audience)
    : d.category === "baby"
      ? "baby"
      : d.category === "child"
        ? "kids"
        : d.size || "adult";
  return {
    clothingCode: d.clothingCode || d.clothingType.slice(0, 8).toUpperCase(),
    clothingType: d.clothingType,
    fabricType: d.fabricType || "unspecified",
    color: d.color || "unspecified",
    innerFabricColor:
      d.itemKind === "accessory" || d.setChoice === "shirt" || d.setChoice === "trouser" ? "" : d.innerFabricColor || "",
    length: isNetela(d) ? d.length : "",
    ownFabric: Boolean(d.ownFabric),
    tiletColor: canHaveTilet(d) ? d.tiletColor || "" : "",
    tiletPattern: canHaveTilet(d) ? d.tiletPattern || "" : "",
    quantity: Math.max(1, Number(d.pieces) || 1),
    notes: d.notes,
    neckType: d.neckType,
    handType: d.handType,
    size,
    measurements,
    productionDays: d.productionDays,
    unitPrice: Number(d.unitPrice) || 0,
    fabricCost: d.fabricCost ?? undefined,
    fabricSize: d.fabricSize || undefined,
    fabricMeters: d.fabricMeters ?? undefined,
    difficultyLevel: d.difficultyLevel,
    audience: d.audience || undefined,
    setChoice: d.setChoice || undefined,
    itemKind: d.itemKind || "garment",
    embroideryType: d.embroideryType || "",
    embroideryWidthCm: d.embroideryWidthCm ?? null,
    embroideryLengthCm: d.embroideryLengthCm ?? null,
    embroideryDensity: d.embroideryType ? d.embroideryDensity || "normal" : "",
    images: (d.images || []).map((img) => ({
      imageUrl: img.imageUrl,
      caption: img.caption || "",
      category: img.category || "other"
    }))
  };
}

/** Steps that apply to this garment (skipped ones are hidden, not just greyed). */
/**
 * Steps that apply to this garment; skipped ones are hidden, not greyed out.
 * Type: only when not chosen yet (or when editing a saved garment).
 * Reuse: only when the customer has earlier garments. Fit: only with measurements.
 */
function editStepsFor(d: Draft, hasPrevious: boolean, includeType = false): EditStep[] {
  const accessory = d.itemKind === "accessory";
  const steps: EditStep[] = [];
  if (!d.clothingType.trim() || (includeType && !accessory)) steps.push(0);
  if (hasPrevious && !accessory) steps.push(1);
  if (!accessory && d.measureScope !== "none") steps.push(2);
  steps.push(3, 4);
  return steps;
}

function firstEditStep(d: Draft, hasPrevious: boolean, includeType = false): EditStep {
  return editStepsFor(d, hasPrevious, includeType)[0];
}

function nextEditStep(d: Draft, step: EditStep, hasPrevious: boolean, includeType = false): EditStep {
  return editStepsFor(d, hasPrevious, includeType).find((s) => s > step) ?? LAST_EDIT_STEP;
}

function prevEditStep(d: Draft, step: EditStep, hasPrevious: boolean, includeType = false): EditStep | "cancel" {
  const earlier = editStepsFor(d, hasPrevious, includeType).filter((s) => s < step);
  return earlier.length ? earlier[earlier.length - 1] : "cancel";
}

export function NewOrderPage() {
  const navigate = useNavigate();
  const { push } = useToast();
  const [params] = useSearchParams();
  const [phase, setPhase] = useState<Phase>("customer");
  const [editStep, setEditStep] = useState<EditStep>(0);
  const [forWhom, setForWhom] = useState("");
  const wearerOf = (d: { wearerName?: string }) => (d.wearerName ?? forWhom).trim();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [types, setTypes] = useState<ClothingTypeConfig[]>([]);
  const [customerId, setCustomerId] = useState<string | null>(params.get("customerId"));
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [reuseMode, setReuseMode] = useState<"scratch" | "previous">("scratch");
  const { user } = useAuth();
  // The manager can take an order but sets no price; the front desk or owner adds it.
  const money = canSeeMoney(user?.role);
  const [deposit, setDeposit] = useState(0);
  const [depositMethod, setDepositMethod] = useState<PaymentMethod>("cash");
  const [due, setDue] = useState("");
  const [fittingDate, setFittingDate] = useState("");
  const [priority, setPriority] = useState<OrderPriority>("NORMAL");
  const [orderKind, setOrderKind] = useState<"individual" | "group" | "stock">(
    params.get("for") === "stock" ? "stock" : "individual"
  );
  const forStock = orderKind === "stock";
  // Ready-made batch name; left empty, the server names it from the pieces.
  const [batchName, setBatchName] = useState("");
  const [groupMode, setGroupMode] = useState<"new" | "existing">("existing");
  const [groups, setGroups] = useState<OrderGroup[]>([]);
  const [groupId, setGroupId] = useState(params.get("groupId") || "");
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupPerson, setNewGroupPerson] = useState("");
  const [newGroupPhone, setNewGroupPhone] = useState("");
  const [newGroupNotes, setNewGroupNotes] = useState("");
  const [useGroupDue, setUseGroupDue] = useState(false);
  const [useGroupPriority, setUseGroupPriority] = useState(false);
  const [garmentWizard, setGarmentWizard] = useState<GarmentWizard>("category");
  const [pendingAudience, setPendingAudience] = useState<ClothingAudience | null>(null);
  const [pendingMaleSet, setPendingMaleSet] = useState<"" | "shirt" | "trouser" | "both">("");
  const [pendingAccessories, setPendingAccessories] = useState<AccessoryKey[]>([]);
  const [collectQueue, setCollectQueue] = useState<Draft[]>([]);
  const [collectTotal, setCollectTotal] = useState(0);
  const [pendingFemaleType, setPendingFemaleType] = useState("");
  const [partLabelMode, setPartLabelMode] = useState<"none" | "all" | "selected">("none");
  /** The chosen group with the people (orders) already in it. */
  const [group, setGroup] = useState<OrderGroup | null>(null);
  const [groupRefresh, setGroupRefresh] = useState(0);
  /** Changes for each new person, so the customer search starts empty. */
  const [personKey, setPersonKey] = useState(0);
  const [savedThisVisit, setSavedThisVisit] = useState<string[]>([]);
  const [designFrom, setDesignFrom] = useState("");

  useEffect(() => {
    apiJson<ClothingTypeConfig[]>("/api/clothing-types").then(setTypes).catch(() => {});
    apiJson<OrderGroup[]>("/api/order-groups")
      .then((rows) => {
        setGroups(rows);
        const preset = params.get("groupId");
        if (preset) {
          setOrderKind("group");
          setGroupMode("existing");
          setGroupId(preset);
        }
      })
      .catch(() => {});
  }, [params]);

  useEffect(() => {
    const cid = params.get("customerId");
    if (!cid) return;
    apiJson<Customer>(`/api/customers/${cid}`)
      .then((c) => {
        setCustomer(c);
        setCustomerId(c._id);
        setCustomerName(c.name);
        setCustomerPhone(c.phone);
        const reuseId = params.get("reuseItem");
        if (reuseId) {
          const found = c.orders?.flatMap((o) => o.items || []).find((it) => it._id === reuseId);
          if (found) {
            setDrafts([{ ...draftFromItem(found), copiedFromPrevious: true }]);
            setGarmentWizard("list");
            setPhase("garments");
          }
        }
      })
      .catch(() => {});
  }, [params]);

  useEffect(() => {
    if (orderKind !== "group" || groupMode !== "existing" || !groupId) {
      setGroup(null);
      return;
    }
    let live = true;
    apiJson<OrderGroup>(`/api/order-groups/${groupId}`)
      .then((g) => {
        if (live) setGroup(g);
      })
      .catch(() => {
        if (live) setGroup(null);
      });
    return () => {
      live = false;
    };
  }, [orderKind, groupMode, groupId, groupRefresh]);

  const groupMembers = useMemo(
    () => (group?.orders || []).filter((o) => designItems(o).length > 0),
    [group]
  );
  // Copy the design from the person saved last, else the first one in the group.
  useEffect(() => {
    if (!groupMembers.length) {
      setDesignFrom("");
      return;
    }
    if (groupMembers.some((o) => o._id === designFrom)) return;
    const last = [...savedThisVisit].reverse().find((id) => groupMembers.some((o) => o._id === id));
    setDesignFrom(last || groupMembers[0]._id);
  }, [groupMembers, savedThisVisit, designFrom]);
  const designSource = groupMembers.find((o) => o._id === designFrom) || null;

  function applyGroupDesign() {
    if (!designSource) return;
    startCollect(designItems(designSource).map(designFromItem));
  }

  const previousItems = useMemo(
    () =>
      (customer?.orders || []).flatMap((o) =>
        (o.items || [])
          .filter((it) => it.itemKind !== "part" && it.itemKind !== "accessory")
          .map((it) => ({ orderId: o.orderId, createdAt: o.createdAt, item: it }))
      ),
    [customer]
  );

  const hasPrevious = previousItems.length > 0;

  // Reaching the measurements step: fill in what we already know about this
  // person (this order first, then past orders and saved profiles).
  const offered = useRef(new Set<string>());
  useEffect(() => {
    if (!editing || editStep !== 2 || forStock || offered.current.has(editing.key)) return;
    offered.current.add(editing.key);
    if (Object.values(editing.measureValues).some(Boolean)) return;
    const now = new Date().toISOString();
    // Only the same person's measurements: a family member never gets the customer's.
    const wearer = wearerOf(editing);
    const known = knownMeasurements(
      editing.category,
      [
        ...drafts
          .filter((d) => d.key !== editing.key && wearerOf(d) === wearer && Object.values(d.measureValues).some(Boolean))
          .map((d) => ({ createdAt: now, size: d.size, measurements: valuesToItemMeasurements(d.category, d.measureValues) })),
        ...previousItems.filter((row) => (row.item.wearerName || "") === wearer).map((row) => ({
          createdAt: row.createdAt,
          size: row.item.size,
          measurements: row.item.measurements as Record<string, unknown> | undefined
        }))
      ],
      (wearer ? [] : customer?.measurements || []) as unknown as Parameters<typeof knownMeasurements>[2]
    );
    if (known) setEditing({ ...editing, measureValues: known.values, filledFrom: known.from });
  }, [editing, editStep, forStock, drafts, previousItems, customer, forWhom]);
  /** Editing an already-saved garment: let the type be changed too. */
  const includeType = Boolean(editing && drafts.some((d) => d.key === editing.key));
  const femaleTypes = useMemo(() => femaleGarmentTypes(types), [types]);
  const stockPieces = drafts.reduce((n, d) => n + Math.max(1, Number(d.pieces) || 1), 0);
  const agreed = drafts.reduce((s, d) => s + (Number(d.unitPrice) || 0) * (forStock ? Math.max(1, Number(d.pieces) || 1) : 1), 0);
  const [quote, setQuote] = useState<{ keys: string[]; data: PriceQuote } | null>(null);
  const [discountOn, setDiscountOn] = useState(false);
  const offer = !forStock && quote?.data.discount.amount ? quote.data.discount : null;
  const payable = discountOn && offer ? offer.payable : agreed;
  const balance = balanceRemaining(payable, deposit);
  const quoteBody =
    money && phase === "review" && drafts.length
      ? JSON.stringify({
          items: drafts.map((d) => ({ ...toPayloadItem(d), images: undefined })),
          customerId: forStock ? undefined : customerId || undefined,
          groupOrder: orderKind === "group",
          deposit,
          priority
        })
      : "";
  useEffect(() => {
    if (!quoteBody) return;
    const keys = drafts.map((d) => d.key);
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const data = await apiJson<PriceQuote>("/api/pricing/quote", { method: "POST", body: quoteBody });
        if (stale) return;
        setQuote({ keys, data });
        // Fill in the estimate wherever nobody has typed a price.
        setDrafts((list) => {
          let changed = false;
          const next = list.map((row) => {
            const price = data.garments[keys.indexOf(row.key)]?.price;
            if (row.priceTouched || !price || row.unitPrice === price) return row;
            changed = true;
            return { ...row, unitPrice: price };
          });
          return changed ? next : list;
        });
      } catch {
        if (!stale) setQuote(null); // no estimate: prices are typed by hand
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
    // drafts is covered by quoteBody
  }, [quoteBody]);

  // The unfinished order survives a reload or a dropped connection.
  const userId = user?.id || "";
  const fromLink = ["customerId", "groupId", "reuseItem", "for"].some((k) => params.get(k));
  const requestId = useRef(newRequestId());
  const kept = useRef(false);
  const [restored, setRestored] = useState(false);
  const snapshot = {
    phase, editStep, forWhom, customerId, customerName, customerPhone, drafts, editing, reuseMode, deposit, depositMethod, due, priority, fittingDate, orderKind, batchName, groupMode, groupId, newGroupName, newGroupPerson, newGroupPhone, newGroupNotes, useGroupDue, useGroupPriority, garmentWizard, pendingAudience, pendingMaleSet, pendingAccessories, collectQueue, collectTotal, pendingFemaleType, partLabelMode, savedThisVisit, designFrom, discountOn
  };

  useEffect(() => {
    if (fromLink) return;
    const saved = loadOrderDraft<typeof snapshot & { requestId: string }>(userId);
    if (!saved) return;
    setPhase(saved.phase);
    setEditStep(saved.editStep);
    setForWhom(saved.forWhom);
    setCustomerId(saved.customerId);
    setCustomerName(saved.customerName);
    setCustomerPhone(saved.customerPhone);
    setDrafts(saved.drafts);
    setEditing(saved.editing);
    setReuseMode(saved.reuseMode);
    setDeposit(saved.deposit);
    setDepositMethod(saved.depositMethod);
    setDue(saved.due);
    setPriority(saved.priority);
    setFittingDate(saved.fittingDate || "");
    setOrderKind(saved.orderKind);
    setBatchName(saved.batchName);
    setGroupMode(saved.groupMode);
    setGroupId(saved.groupId);
    setNewGroupName(saved.newGroupName);
    setNewGroupPerson(saved.newGroupPerson);
    setNewGroupPhone(saved.newGroupPhone);
    setNewGroupNotes(saved.newGroupNotes);
    setUseGroupDue(saved.useGroupDue);
    setUseGroupPriority(saved.useGroupPriority);
    setGarmentWizard(saved.garmentWizard);
    setPendingAudience(saved.pendingAudience);
    setPendingMaleSet(saved.pendingMaleSet);
    setPendingAccessories(saved.pendingAccessories);
    setCollectQueue(saved.collectQueue);
    setCollectTotal(saved.collectTotal);
    setPendingFemaleType(saved.pendingFemaleType);
    setPartLabelMode(saved.partLabelMode);
    setSavedThisVisit(saved.savedThisVisit);
    setDesignFrom(saved.designFrom);
    setDiscountOn(saved.discountOn);
    requestId.current = saved.requestId;
    kept.current = true;
    setRestored(true);
    if (saved.customerId) {
      apiJson<Customer>(`/api/customers/${saved.customerId}`).then(setCustomer).catch(() => {});
    }
  }, []);

  const snapshotJson = JSON.stringify({ ...snapshot, requestId: requestId.current });
  const worthKeeping = Boolean(drafts.length || editing || (!fromLink && customerName.trim() && customerPhone.trim()));
  useEffect(() => {
    if (worthKeeping) {
      kept.current = true;
      saveOrderDraft(userId, snapshotJson);
    } else if (kept.current) {
      kept.current = false;
      clearOrderDraft(userId);
    }
  }, [snapshotJson]);

  function resetAddSession() {
    setPendingAudience(null);
    setPendingMaleSet("");
    setPendingAccessories([]);
    setPendingFemaleType("");
    setCollectQueue([]);
    setCollectTotal(0);
  }

  function beginAdd() {
    resetAddSession();
    setGarmentWizard("category");
    setPhase("garments");
  }

  function pickAudience(id: ClothingAudience) {
    setPendingAudience(id);
    setPendingMaleSet("");
    setPendingAccessories([]);
    setPendingFemaleType("");
    setGarmentWizard("options");
  }

  function draftsForCurrentSelection(): Draft[] | null {
    if (!pendingAudience) return null;
    const extras = pendingAccessories.map((key) =>
      draftFromType(types, key, pendingAudience, key === "belt" ? "belt" : "netela")
    );
    if (isMaleAudience(pendingAudience)) {
      if (!pendingMaleSet) return null;
      if (pendingMaleSet === "both") {
        return [
          draftFromType(types, "shirt", pendingAudience, "both"),
          draftFromType(types, "pants", pendingAudience, "both"),
          ...extras
        ];
      }
      return [
        draftFromType(
          types,
          pendingMaleSet === "shirt" ? "shirt" : "pants",
          pendingAudience,
          pendingMaleSet
        ),
        ...extras
      ];
    }
    const picked = femaleTypes.find((t) => t.key === pendingFemaleType);
    const main: Draft = {
      ...emptyDraft(),
      clothingType: picked?.label || "",
      clothingCode: picked ? String(picked.key).toUpperCase() : "",
      category: audienceMeasureCategory(pendingAudience),
      size: audienceSize(pendingAudience),
      audience: pendingAudience,
      setChoice: "garment",
      measureScope: "all",
      itemKind: "garment"
    };
    return [main, ...extras];
  }

  function startCollect(items: Draft[]) {
    const [first, ...rest] = items;
    if (!first) return;
    setCollectQueue(rest);
    setCollectTotal(items.length);
    setEditing(first);
    setEditStep(firstEditStep(first, hasPrevious));
    setReuseMode("scratch");
    setPhase("edit");
  }

  function continueFromOptions() {
    const items = draftsForCurrentSelection();
    if (!items?.length) return;
    startCollect(items);
  }

  function optionsReady() {
    if (!pendingAudience) return false;
    if (isMaleAudience(pendingAudience)) return Boolean(pendingMaleSet);
    // Women / girls: pick the main garment here (skips the separate Type step).
    return Boolean(pendingFemaleType) || femaleTypes.length === 0;
  }

  function beginEdit(d: Draft) {
    setCollectQueue([]);
    setCollectTotal(0);
    setEditing({ ...d, measureValues: { ...d.measureValues }, images: [...(d.images || [])] });
    setEditStep(firstEditStep(d, hasPrevious, true));
    setReuseMode("scratch");
    setPhase("edit");
  }

  function applyPreviousToEdit(src: OrderItem) {
    if (!editing) return;
    const next = draftFromItem(src);
    setEditing({
      ...next,
      key: editing.key,
      copiedFromPrevious: true,
      audience: editing.audience,
      setChoice: editing.setChoice,
      measureScope: editing.measureScope,
      itemKind: editing.itemKind,
      size: editing.audience ? audienceSize(editing.audience) : next.size,
      category: editing.audience ? audienceMeasureCategory(editing.audience) : next.category
    });
    setReuseMode("previous");
    setEditStep(nextEditStep(editing, 1, hasPrevious, includeType));
  }

  function saveEditing() {
    if (!editing || !editing.clothingType.trim()) return;
    setDrafts((list) => {
      const idx = list.findIndex((d) => d.key === editing.key);
      if (idx === -1) return [...list, editing];
      const copy = [...list];
      copy[idx] = editing;
      return copy;
    });
    push(`${typeName(editing.clothingType)} saved`, "ok");
    if (collectQueue.length) {
      const [next, ...rest] = collectQueue;
      setCollectQueue(rest);
      setEditing(next);
      setEditStep(firstEditStep(next, hasPrevious));
      setReuseMode("scratch");
      return;
    }
    setEditing(null);
    resetAddSession();
    setGarmentWizard("list");
    setPhase("garments");
  }

  function cancelEditing() {
    setEditing(null);
    setCollectQueue([]);
    setCollectTotal(0);
    setGarmentWizard(drafts.length ? "list" : "category");
    setPhase("garments");
  }

  function removeDraft(key: string) {
    setDrafts((list) => {
      const next = list.filter((d) => d.key !== key);
      if (!next.length) setGarmentWizard("category");
      return next;
    });
  }

  function canEditNext() {
    if (!editing) return false;
    if (editStep === 0) return Boolean(editing.clothingType.trim());
    if (editStep === 3 && isNetela(editing)) return Boolean(editing.length);
    return true;
  }

  async function create(nextPerson = false) {
    if (!drafts.length || !due) return;
    const dueDate = new Date(due);
    if (Number.isNaN(dueDate.getTime())) {
      setErr("Enter a valid due date");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      let resolvedGroupId = groupId || undefined;
      if (orderKind === "group" && groupMode === "new") {
        if (!newGroupName.trim()) {
          setErr("Group name is required");
          setBusy(false);
          return;
        }
        const createdGroup = await apiJson<OrderGroup>("/api/order-groups", {
          method: "POST",
          body: JSON.stringify({
            name: newGroupName.trim(),
            responsibleName: newGroupPerson,
            responsiblePhone: newGroupPhone,
            notes: newGroupNotes,
            sharedDueDate: useGroupDue && due ? new Date(due).toISOString() : undefined,
            sharedPriority: useGroupPriority ? priority : undefined
          })
        });
        resolvedGroupId = createdGroup._id;
        // From now on this visit adds people to that group.
        setGroups((list) => [...list, createdGroup]);
        setGroupMode("existing");
        setGroupId(createdGroup._id);
      }
      const created = await apiJson<Order>("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          clientRequestId: requestId.current,
          forStock: forStock || undefined,
          batchName: forStock && batchName.trim() ? batchName.trim() : undefined,
          customerId: forStock ? undefined : customerId || undefined,
          customerName: forStock || customerId ? undefined : customerName,
          customerPhone: forStock || customerId ? undefined : customerPhone,
          requiredCompletionDate: dueDate.toISOString(),
          priority,
          fittingDate: !forStock && fittingDate ? new Date(fittingDate).toISOString() : undefined,
          totalAgreedPrice: Number(agreed),
          applyDiscount: (discountOn && Boolean(offer)) || undefined,
          depositPaid: Number(deposit),
          depositMethod,
          items: drafts.map((d) => {
            const cfg = types.find(
              (t) => t.label.toLowerCase() === d.clothingType.toLowerCase() || t.key === d.clothingCode.toLowerCase()
            );
            return {
              ...toPayloadItem(d),
              wearerName: forStock ? "" : wearerOf(d),
              itemKind: d.itemKind || (cfg?.itemKind === "accessory" ? "accessory" : "garment"),
              selectedPartCodes: d.selectedPartCodes || []
            };
          }),
          partLabelMode,
          groupId: orderKind === "group" ? resolvedGroupId : undefined,
          useGroupDueDate: orderKind === "group" && useGroupDue,
          useGroupPriority: orderKind === "group" && useGroupPriority
        })
      });
      clearOrderDraft(userId);
      kept.current = false;
      if (created.replayed) {
        push(`This order was already saved as ${created.orderId}. Edit it if anything has changed.`, "ok");
        navigate(`/orders/${encodeURIComponent(created.orderId)}`, { replace: true });
        return;
      }
      const cid = created.customer?._id || customerId;
      const first = drafts.find((d) => !wearerOf(d) && Object.values(d.measureValues).some(Boolean));
      if (!forStock && cid && first) {
        try {
          await apiJson(`/api/customers/${cid}/measurements`, {
            method: "POST",
            body: JSON.stringify(valuesToCustomerMeasurementBody(first.category, first.measureValues))
          });
        } catch {
          /* best-effort */
        }
      }
      const garmentCount = (created.items || []).filter((it) => it.itemKind !== "part").length;
      if (orderKind === "group" && resolvedGroupId) {
        const who = forWhom || customerName || customer?.name || "Order";
        if (nextPerson) {
          // Stay in the group: same due date and priority, next person.
          push(`${who} saved · ${created.orderId}. Now the next person.`, "ok");
          requestId.current = newRequestId();
          setRestored(false);
          setSavedThisVisit((list) => [...list, created._id]);
          setDesignFrom(created._id);
          setGroupRefresh((n) => n + 1);
          setCustomer(null);
          setCustomerId(null);
          setCustomerName("");
          setCustomerPhone("");
          setForWhom("");
          setDrafts([]);
          setEditing(null);
          setDeposit(0);
          setFittingDate("");
          resetAddSession();
          setGarmentWizard("category");
          setPersonKey((k) => k + 1);
          setPhase("customer");
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        push(`${who} saved · ${created.orderId}`, "ok");
        navigate(`/orders/groups/${resolvedGroupId}`, { replace: true });
        return;
      }
      push(
        forStock
          ? `${created.orderId} · ${created.customerName || "Ready-made"} · ${garmentCount} piece${garmentCount === 1 ? "" : "s"}, each with its own label`
          : `Order created · ${garmentCount} garment${garmentCount === 1 ? "" : "s"}`,
        "ok"
      );
        navigate(`/orders/${encodeURIComponent(created.orderId)}`, { replace: true });
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not create order");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="New order"
        description="Customer, then garments, then due date and deposit."
      />

      <ol className="flex flex-wrap gap-1.5">
        {[
          { id: "customer", label: "Customer" },
          { id: "garments", label: "Garments" },
          { id: "review", label: "Due date & finish" }
        ].map((s, i) => {
          const active = phase === s.id || (s.id === "garments" && phase === "edit");
          const done =
            (s.id === "customer" && phase !== "customer") ||
            (s.id === "garments" && phase === "review");
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => {
                  if (s.id === "customer") setPhase("customer");
                  if (s.id === "garments" && (customerId || customerName)) {
                    setGarmentWizard(drafts.length ? "list" : "category");
                    setPhase("garments");
                  }
                  if (s.id === "review" && drafts.length) setPhase("review");
                }}
                className={clsx(
                  "min-h-11 rounded-control px-3 py-2 text-[11px] font-medium",
                  active ? "bg-accent text-white" : done ? "bg-accent-soft text-accent" : "bg-canvas text-ink-faint"
                )}
              >
                {i + 1}. {s.label}
              </button>
            </li>
          );
        })}
      </ol>

      {restored && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2">
          <p className="text-sm text-ink">Your unfinished order is back.</p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              if (!window.confirm("Throw away this unfinished order?")) return;
              clearOrderDraft(userId);
              window.location.assign("/orders/new");
            }}
          >
            Start over
          </Button>
        </div>
      )}

      {err && <ErrorState message={err} />}

      <div className="ui-card p-5">
        {phase === "customer" && (
          <div className="space-y-5">
            <fieldset>
              <legend className="ui-label">Order type</legend>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  className={clsx(
                    "min-h-11 rounded-control px-3 text-sm",
                    orderKind === "individual" ? "bg-accent text-white" : "bg-canvas text-ink-muted"
                  )}
                  onClick={() => setOrderKind("individual")}
                >
                  Individual
                </button>
                <button
                  type="button"
                  className={clsx(
                    "min-h-11 rounded-control px-3 text-sm",
                    orderKind === "group" ? "bg-accent text-white" : "bg-canvas text-ink-muted"
                  )}
                  onClick={() => setOrderKind("group")}
                >
                  Group / event
                </button>
                <button
                  type="button"
                  className={clsx(
                    "min-h-11 rounded-control px-3 text-sm",
                    orderKind === "stock" ? "bg-accent text-white" : "bg-canvas text-ink-muted"
                  )}
                  onClick={() => setOrderKind("stock")}
                >
                  Ready-made for the shop
                </button>
              </div>
            </fieldset>
            {forStock && (
              <>
                <p className="rounded-control bg-canvas px-3 py-3 text-sm text-ink-muted">
                  Made in the workshop for the shop — no customer. It gets an RMD number, goes through the normal
                  steps, and every piece gets its own label with its sale price on it.
                </p>
                <Labeled label="Batch name (optional)">
                  <input
                    className="ui-input"
                    maxLength={60}
                    value={batchName}
                    placeholder="e.g. Timket collection — or leave empty to name it from the pieces"
                    onChange={(e) => setBatchName(e.target.value)}
                  />
                </Labeled>
              </>
            )}
            {orderKind === "group" && (
              <div className="space-y-3 rounded-control border border-line p-3">
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={groupMode === "existing" ? "primary" : "secondary"}
                    onClick={() => setGroupMode("existing")}
                  >
                    Add to existing group
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={groupMode === "new" ? "primary" : "secondary"}
                    onClick={() => setGroupMode("new")}
                  >
                    Create new group
                  </Button>
                </div>
                {groupMode === "existing" ? (
                  <select className="ui-input" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                    <option value="">Select group…</option>
                    {groups.map((g) => (
                      <option key={g._id} value={g._id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      className="ui-input"
                      placeholder="Group name"
                      value={newGroupName}
                      onChange={(e) => setNewGroupName(e.target.value)}
                    />
                    <input
                      className="ui-input"
                      placeholder="Responsible person"
                      value={newGroupPerson}
                      onChange={(e) => setNewGroupPerson(e.target.value)}
                    />
                    <input
                      className="ui-input"
                      placeholder="Responsible phone"
                      value={newGroupPhone}
                      onChange={(e) => setNewGroupPhone(e.target.value)}
                    />
                    <input
                      className="ui-input sm:col-span-2"
                      placeholder="Notes"
                      value={newGroupNotes}
                      onChange={(e) => setNewGroupNotes(e.target.value)}
                    />
                  </div>
                )}
                <p className="text-xs text-ink-muted">
                  Each person gets their own order and labels inside the group. After saving one person you can add the
                  next without leaving this page.
                </p>
                {group && (
                  <div className="rounded-control bg-canvas px-3 py-2">
                    <p className="text-xs font-semibold text-ink">
                      {group.name} · {groupMembers.length} {groupMembers.length === 1 ? "person" : "people"} so far
                    </p>
                    {groupMembers.length > 0 ? (
                      <ul className="mt-1 space-y-0.5 text-xs text-ink-muted">
                        {groupMembers.map((o) => (
                          <li key={o._id} className="flex flex-wrap gap-x-2">
                            <span className="font-medium text-ink">
                              {savedThisVisit.includes(o._id) ? "✓ " : ""}
                              {personName(o)}
                            </span>
                            <span className="tabular">{o.orderId}</span>
                            <span>{designItems(o).map((it) => it.clothingType).join(", ")}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1 text-xs text-ink-muted">No one yet — this is the first person.</p>
                    )}
                  </div>
                )}
              </div>
            )}
          {orderKind === "group" && savedThisVisit.length > 0 && (
            <p className="text-sm font-semibold text-ink">Next person in {group?.name || "the group"}</p>
          )}
          {!forStock && (
          <CustomerPicker
            key={personKey}
            customerId={customerId}
            customerName={customerName}
            customerPhone={customerPhone}
            forWhom={forWhom}
            onFamily={setForWhom}
            onSelect={(c, latest) => {
              setForWhom("");
              setCustomer(c);
              setCustomerId(c._id);
              setCustomerName(c.name);
              setCustomerPhone(c.phone);
              if (latest && !drafts.length) {
                /* preload category onto the next garment add */
              }
            }}
            onClear={() => {
              setForWhom("");
              setCustomer(null);
              setCustomerId(null);
              setCustomerName("");
              setCustomerPhone("");
            }}
            onNamePhoneChange={(n, p) => {
              setCustomerName(n);
              setCustomerPhone(p);
            }}
          />
          )}
          </div>
        )}

        {phase === "garments" && (
          <div className="space-y-4">
            {drafts.length > 0 && (
              <ul className="space-y-2">
                {drafts.map((d, i) => (
                  <li
                    key={d.key}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-3 py-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-ink">
                        {i + 1}. {typeName(d.clothingType) || "Untitled garment"}
                        {d.itemKind === "accessory" ? (
                          <span className="ml-2 text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                            accessory
                          </span>
                        ) : null}
                        {d.copiedFromPrevious ? (
                          <span className="ml-2 text-[11px] font-medium text-accent">Copied · still editable</span>
                        ) : null}
                      </p>
                      <p className="text-xs text-ink-muted">
                        {[audienceShortLabel(d.audience), d.fabricType || "Fabric TBD", d.color || "Color TBD", money ? formatMoney(d.unitPrice) : ""]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button type="button" size="sm" variant="secondary" onClick={() => beginEdit(d)}>
                        Edit
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => removeDraft(d.key)}>
                        Remove
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {garmentWizard === "list" && drafts.length > 0 && (
              <Button type="button" variant="secondary" onClick={beginAdd}>
                Add another garment
              </Button>
            )}

            {garmentWizard === "category" && orderKind === "group" && designSource && drafts.length === 0 && (
              <div className="rounded-control border-2 border-accent/40 bg-accent-soft/40 p-4">
                <p className="text-sm font-semibold text-ink">Same design as the group</p>
                <p className="mt-1 text-xs text-ink-muted">
                  Copies the garments, fabric, colours, neck, sleeve, design photos and price. You then enter this
                  person's measurements; anything else can still be changed for them.
                </p>
                {groupMembers.length > 1 && (
                  <label className="mt-3 block text-xs text-ink-muted">
                    Copy from
                    <select className="ui-input mt-1" value={designFrom} onChange={(e) => setDesignFrom(e.target.value)}>
                      {groupMembers.map((o) => (
                        <option key={o._id} value={o._id}>
                          {personName(o)} · {o.orderId}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <ul className="mt-3 space-y-1 text-sm text-ink">
                  {designItems(designSource).map((it) => (
                    <li key={it._id || it.clothingCode}>
                      <span className="font-medium">{typeName(it.clothingType)}</span>
                      <span className="text-ink-muted">
                        {" "}
                        · {[it.fabricType, it.color, it.length === "full" ? "Full length" : it.length === "short" ? "Short" : ""]
                          .filter((v) => v && v !== "unspecified")
                          .join(" · ")}
                        {it.images?.length ? ` · ${it.images.length} photo${it.images.length === 1 ? "" : "s"}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
                <Button type="button" className="mt-3" onClick={applyGroupDesign}>
                  Use this design for {customerName || customer?.name || "this person"}
                </Button>
                <p className="mt-3 text-xs text-ink-muted">Or pick a different design below.</p>
              </div>
            )}

            {garmentWizard === "category" && (
              <fieldset>
                <legend className="ui-label">What kind of clothing?</legend>
                <p className="mt-1 text-xs text-ink-muted">
                  Choose a category first. Options come on the next screen.
                </p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {CLOTHING_AUDIENCE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={clsx(
                        "min-h-16 rounded-control px-4 py-3 text-left transition",
                        pendingAudience === opt.id ? "bg-accent text-white" : "bg-canvas text-ink hover:bg-accent-soft"
                      )}
                      onClick={() => pickAudience(opt.id)}
                    >
                      <span className="block text-sm font-semibold">{typeName(opt.label)}</span>
                      <span
                        className={clsx(
                          "mt-1 block text-xs",
                          pendingAudience === opt.id ? "text-white/80" : "text-ink-muted"
                        )}
                      >
                        {opt.hint}
                      </span>
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

            {garmentWizard === "options" && pendingAudience && (
              <fieldset>
                <legend className="ui-label">
                  {isMaleAudience(pendingAudience) ? "Shirt, trouser, or both" : "Garment, plus belt or netela"}
                </legend>
                {isMaleAudience(pendingAudience) ? (
                  <>
                    <div className="mt-3 grid gap-2 sm:grid-cols-3">
                      {MALE_SET_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={clsx(
                            "min-h-14 rounded-control px-3 text-left text-sm font-medium",
                            pendingMaleSet === opt.id ? "bg-accent text-white" : "bg-canvas text-ink-muted"
                          )}
                          onClick={() => setPendingMaleSet(opt.id)}
                        >
                          {typeName(opt.label)}
                        </button>
                      ))}
                    </div>
                    {pendingMaleSet ? (
                      <p className="mt-2 text-xs text-ink-muted">{maleSetHelper(pendingMaleSet)}</p>
                    ) : (
                      <p className="mt-2 text-xs text-ink-muted">Pick one option, then continue to measurements.</p>
                    )}
                    <p className="mt-4 text-xs font-semibold text-ink">Netela (optional)</p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-3">
                      {FEMALE_ACCESSORY_OPTIONS.filter((opt) => NETELA_KEYS.includes(opt.id)).map((opt) => {
                        const on = pendingAccessories.includes(opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={on}
                            className={clsx("min-h-14 rounded-control px-3 text-left text-sm font-medium", on ? "bg-accent text-white" : "bg-canvas text-ink-muted")}
                            onClick={() => setPendingAccessories(on ? [] : [opt.id])}
                          >
                            {typeName(types.find((t) => t.key === opt.id)?.label || opt.label)}
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <>
                    {femaleTypes.length > 0 && (
                      <>
                        <p className="mt-2 text-xs font-semibold text-ink">Garment</p>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          {femaleTypes.map((t) => (
                            <button
                              key={t.key}
                              type="button"
                              className={clsx(
                                "min-h-14 rounded-control px-3 text-left text-sm font-medium",
                                pendingFemaleType === t.key ? "bg-accent text-white" : "bg-canvas text-ink-muted"
                              )}
                              onClick={() => setPendingFemaleType(t.key)}
                            >
                              {typeName(t.label)}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                    <p className="mt-4 text-xs font-semibold text-ink">Accessories (optional)</p>
                    <p className="mt-1 text-xs text-ink-muted">Each one is its own item with its own label.</p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {FEMALE_ACCESSORY_OPTIONS.map((opt) => {
                        const on = pendingAccessories.includes(opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={clsx(
                              "min-h-14 rounded-control px-3 text-left text-sm font-medium",
                              on ? "bg-accent text-white" : "bg-canvas text-ink-muted"
                            )}
                            onClick={() =>
                              setPendingAccessories((list) => {
                                if (on) return list.filter((id) => id !== opt.id);
                                // One netela per order: picking a kind replaces another kind.
                                const rest = NETELA_KEYS.includes(opt.id)
                                  ? list.filter((id) => !NETELA_KEYS.includes(id))
                                  : list;
                                return [...rest, opt.id];
                              })
                            }
                          >
                            {typeName(types.find((t) => t.key === opt.id)?.label || opt.label)}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-xs text-ink-muted">
                      {pendingAccessories.length
                        ? `Selected accessories will be added as separate items${
                            pendingAccessories.length === 2 ? " (belt and netela)." : "."
                          }`
                        : "No accessories — just the garment."}
                    </p>
                  </>
                )}
              </fieldset>
            )}

            {garmentWizard === "list" && drafts.length === 0 && (
              <EmptyState
                title="No garments yet"
                body="Add the first piece. You can mix categories on the same order."
                action={
                  <Button type="button" onClick={beginAdd}>
                    Add garment
                  </Button>
                }
              />
            )}
          </div>
        )}

        {phase === "edit" && editing && (
          <div className="space-y-4">
            <div className="rounded-control bg-canvas px-3 py-2">
              <p className="text-sm font-semibold text-ink">
                {collectTotal > 1
                  ? `Item ${collectTotal - collectQueue.length} of ${collectTotal}: `
                  : drafts.some((d) => d.key === editing.key)
                    ? "Editing: "
                    : "Adding: "}
                {typeName(editing.clothingType) || "new garment"}
                {editing.fromGroup ? (
                  <span className="ml-2 text-[11px] font-medium text-accent">
                    {editing.itemKind === "accessory" ? "Group design" : "Group design · only measurements are new"}
                  </span>
                ) : null}
              </p>
              {drafts.filter((d) => d.key !== editing.key).length > 0 && (
                <p className="mt-0.5 text-xs text-ink-muted">
                  Already in this order:{" "}
                  {drafts
                    .filter((d) => d.key !== editing.key)
                    .map((d) => `${typeName(d.clothingType)} ✓`)
                    .join(" · ")}
                </p>
              )}
            </div>
            <ol className="flex flex-wrap gap-1">
              {editStepsFor(editing, hasPrevious, includeType).map((i) => (
                <li key={EDIT_LABELS[i]}>
                  <span
                    className={clsx(
                      "rounded-control px-2 py-0.5 text-[10px] font-medium",
                      i === editStep ? "bg-accent text-white" : i < editStep ? "bg-accent-soft text-accent" : "bg-canvas text-ink-faint"
                    )}
                  >
                    {EDIT_LABELS[i]}
                  </span>
                </li>
              ))}
            </ol>

            {!forStock && (editStep === 2 || (editStep === 3 && editing.measureScope === "none")) && (
              <Labeled label="Who wears it, if not the customer?">
                <input
                  className="ui-input"
                  maxLength={60}
                  placeholder="Family member's name"
                  value={editing.wearerName ?? forWhom}
                  onChange={(e) => {
                    const wearerName = e.target.value;
                    // Filled-in numbers belong to the previous name: look again for this one.
                    if (editing.filledFrom || !Object.values(editing.measureValues).some(Boolean)) {
                      offered.current.delete(editing.key);
                    }
                    setEditing((d) =>
                      d ? { ...d, wearerName, ...(d.filledFrom ? { measureValues: {}, filledFrom: undefined } : {}) } : d
                    );
                  }}
                />
              </Labeled>
            )}

            {editStep === 0 && (
              <div className="space-y-2">
                {editing.audience && isFemaleAudience(editing.audience) ? (
                  <p className="text-xs text-ink-muted">
                    Pick the garment. Belt and netela were chosen on the previous screen.
                  </p>
                ) : null}
                <ClothingTypePicker
                  types={
                    editing.audience && isFemaleAudience(editing.audience) && editing.itemKind !== "accessory"
                      ? femaleTypes
                      : types.filter((t) => t.active !== false)
                  }
                  value={editing.clothingType}
                onChange={(t) =>
                  setEditing((d) =>
                    d
                      ? {
                          ...d,
                          clothingType: t.label,
                          clothingCode: String(t.key || t.label)
                            .trim()
                            .replace(/\s+/g, "_")
                            .toUpperCase()
                            .slice(0, 12)
                        }
                      : d
                  )
                }
                />
              </div>
            )}

            {editStep === 1 && (
              <div className="space-y-3">
                {editing.copiedFromPrevious && (
                  <p className="rounded-control bg-accent-soft px-3 py-2 text-xs text-accent">
                    Copied from a previous garment. Change anything that is different this time.
                  </p>
                )}
                {previousItems.length ? (
                  <div role="group" aria-label="Where to start" className="flex flex-wrap gap-2">
                    {([
                      ["scratch", "New garment"],
                      ["previous", "Copy a previous garment"]
                    ] as const).map(([mode, text]) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={reuseMode === mode}
                        onClick={() => setReuseMode(mode)}
                        className={clsx(
                          "min-h-12 rounded-control border px-4 text-sm font-semibold",
                          reuseMode === mode
                            ? "border-accent bg-accent-soft text-accent"
                            : "border-line bg-surface text-ink hover:bg-canvas"
                        )}
                      >
                        {reuseMode === mode ? "✓ " : ""}
                        {text}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-ink-muted">
                    A new garment. This customer has nothing to copy yet — press Continue to take measurements.
                  </p>
                )}
                {reuseMode === "previous" && (
                  <ul className="space-y-2">
                    {previousItems.map((row) => (
                      <li key={row.item._id || `${row.orderId}-${row.item.clothingCode}`}>
                        <button
                          type="button"
                          className="w-full rounded-control border border-line px-3 py-2 text-left text-sm hover:bg-canvas"
                          onClick={() => applyPreviousToEdit(row.item)}
                        >
                          <span className="font-medium">{typeName(row.item.clothingType)}</span>
                          <span className="block text-xs text-ink-muted">
                            {row.orderId} · {row.item.fabricType} · {row.item.color}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {!previousItems.length && (
                  <p className="text-sm text-ink-muted">No previous garments for this customer.</p>
                )}
              </div>
            )}

            {editStep === 2 && (
              <div className="space-y-4">
                {editing.audience ? (
                  <p className="text-sm text-ink-muted">
                    {audienceShortLabel(editing.audience)}
                    {editing.setChoice === "shirt"
                      ? " · shirt measurements (upper body)"
                      : editing.setChoice === "trouser"
                        ? " · trouser measurements (lower body)"
                        : editing.setChoice === "both"
                          ? editing.measureScope === "upper"
                            ? " · shirt measurements (upper body)"
                            : editing.measureScope === "lower"
                              ? " · trouser measurements (lower body)"
                              : " · shirt and trouser measurements"
                          : " · measurements"}
                  </p>
                ) : (
                  <select
                    className="ui-input"
                    value={editing.category}
                    onChange={(e) =>
                      setEditing((d) => (d ? { ...d, category: e.target.value as MeasurementCategory } : d))
                    }
                  >
                    <option value="male">Adult male</option>
                    <option value="female">Adult female</option>
                    <option value="child">Child</option>
                    <option value="baby">Baby</option>
                  </select>
                )}
                {editing.filledFrom && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-accent-soft px-3 py-2 text-xs text-accent">
                    <p>Filled in from this customer's measurements ({formatDate(editing.filledFrom)}). Check and change what is different.</p>
                    <button
                      type="button"
                      className="min-h-9 rounded-control px-2 font-semibold underline"
                      onClick={() => setEditing((d) => (d ? { ...d, measureValues: {}, filledFrom: undefined } : d))}
                    >
                      Start empty
                    </button>
                  </div>
                )}
                {groupsForScope(editing.category, editing.measureScope || "all").map((group) => (
                  <div key={group.id}>
                    <p className="ui-label mb-2">{group.label}</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {group.fields.map((f) => (
                        <label key={f.key} className="block text-xs text-ink-muted">
                          {f.label} ({f.unit})
                          <input
                            className="ui-input"
                            inputMode="decimal"
                            aria-label={`${f.label} (${f.unit})`}
                            value={editing.measureValues[f.key] || ""}
                            onChange={(e) =>
                              setEditing((d) =>
                                d
                                  ? { ...d, measureValues: { ...d.measureValues, [f.key]: cleanNumber(e.target.value) } }
                                  : d
                              )
                            }
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {editStep === 3 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {isNetela(editing) ? (
                  <div className="sm:col-span-2">
                    <Labeled label="Length">
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {NETELA_LENGTHS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={editing.length === opt.id}
                            onClick={() => setEditing((d) => (d ? { ...d, length: opt.id } : d))}
                            className={clsx(
                              "min-h-11 rounded-control px-4 py-1.5 text-sm font-medium",
                              editing.length === opt.id ? "bg-accent text-white" : "bg-canvas text-ink-muted hover:text-ink"
                            )}
                          >
                            {typeName(opt.label)}
                          </button>
                        ))}
                      </div>
                      {!editing.length && <p className="text-xs text-ink-muted">Pick one to continue.</p>}
                    </Labeled>
                  </div>
                ) : null}
                <Labeled label="Fabric">
                  <ChipRow
                    options={FABRIC_OPTIONS}
                    value={editing.fabricType}
                    onPick={(v) => setEditing((d) => (d ? { ...d, fabricType: v } : d))}
                  />
                </Labeled>
                {!forStock && (
                  <label className="flex min-h-11 items-center gap-2 self-end text-sm text-ink">
                    <input type="checkbox" checked={Boolean(editing.ownFabric)} onChange={(e) => setEditing((d) => (d ? { ...d, ownFabric: e.target.checked } : d))} />
                    Customer brought the fabric
                  </label>
                )}
                <Labeled label="Fabric color">
                  <ColorPick
                    key={editing.key}
                    options={COLOR_OPTIONS}
                    value={editing.color}
                    onPick={(v) => setEditing((d) => (d ? { ...d, color: v } : d))}
                  />
                </Labeled>
                {editing.itemKind === "accessory" || editing.setChoice === "shirt" || editing.setChoice === "trouser" ? null : (
                  <Labeled label="Inner fabric (Geber) color">
                    <ChipRow
                      options={GEBER_OPTIONS}
                      value={editing.innerFabricColor}
                      onPick={(v) => setEditing((d) => (d ? { ...d, innerFabricColor: v } : d))}
                    />
                  </Labeled>
                )}
                {editing.itemKind === "accessory" || editing.measureScope === "lower" ? null : (
                  <>
                <Labeled label="Collar / neck">
                  <select
                    className="ui-input"
                    value={editing.neckType}
                    onChange={(e) => setEditing((d) => (d ? { ...d, neckType: e.target.value as NeckType } : d))}
                  >
                    <option value="oval">Oval</option>
                    <option value="V-shape">V-shape</option>
                    <option value="square">Square</option>
                  </select>
                </Labeled>
                <Labeled label="Sleeve / hand">
                  <select
                    className="ui-input"
                    value={editing.handType}
                    onChange={(e) => setEditing((d) => (d ? { ...d, handType: e.target.value as HandType } : d))}
                  >
                    <option value="normal">Normal</option>
                    <option value="wide">Wide</option>
                  </select>
                </Labeled>
                  </>
                )}
                {canHaveTilet(editing) && (
                  <div className="sm:col-span-2">
                    <TiletFields
                      value={editing}
                      onChange={(patch) => setEditing((d) => (d ? { ...d, ...patch } : d))}
                      onError={setErr}
                    />
                  </div>
                )}
                {typeHasEmbroidery(types, editing) && (
                  <div className="sm:col-span-2">
                    <EmbroiderySpecsFields
                      value={editing}
                      netela={isNetelaItem(editing)}
                      onChange={(patch) => setEditing((d) => (d ? { ...d, ...patch } : d))}
                    />
                  </div>
                )}
                <div className="sm:col-span-2">
                  <Labeled label="Special instructions">
                    <textarea
                      className="ui-input min-h-[72px]"
                      value={editing.notes}
                      onChange={(e) => setEditing((d) => (d ? { ...d, notes: e.target.value } : d))}
                    />
                  </Labeled>
                </div>
              </div>
            )}

            {editStep === 4 && (
              <div className="space-y-4">
                {forStock && (
                  <Labeled label="How many pieces (each gets its own label)">
                    <input
                      className="ui-input tabular"
                      type="number"
                      min={1}
                      max={50}
                      inputMode="numeric"
                      value={editing.pieces || ""}
                      placeholder="1"
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        // Empty means 1 (the grey hint); nothing is pre-typed, so "3" stays 3.
                        const v = e.target.value;
                        const n = v === "" ? undefined : Math.min(50, Math.max(1, Math.floor(Number(v)) || 1));
                        setEditing((d) => (d ? { ...d, pieces: n } : d));
                      }}
                    />
                  </Labeled>
                )}
                {money && (
                  <p className="text-xs text-ink-muted">The price is set on the last step.</p>
                )}
                <div>
                  <ImageGalleryUploader
                    images={editing.images || []}
                    onChange={(images: OrderItemImage[]) => setEditing((d) => (d ? { ...d, images } : d))}
                    onError={setErr}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {phase === "review" && (
          <div className="mb-6 space-y-4 text-sm">
            <Row
              k={forStock ? "Batch" : "Customer"}
              v={forStock ? batchName.trim() || "Named from the pieces (RMD number)" : forWhom ? `${forWhom} (${customerName})` : customerName || customer?.name || "—"}
            />
            <Row k="Due" v={`${due || "—"} · ${priority}`} />
            {money && !forStock && <Row k="Deposit / balance" v={`${formatMoney(deposit)} / ${formatMoney(balance)}`} />}
            {drafts.some((d) => d.audience) ? (
              <Row
                k="Categories"
                v={[...new Set(drafts.map((d) => audienceShortLabel(d.audience)).filter(Boolean))].join(", ")}
              />
            ) : null}
            <ul className="space-y-3">
              {drafts.map((d) => (
                <li key={d.key} className="rounded-lg border border-line p-4">
                  <div className="flex justify-between gap-3">
                    <p className="font-semibold text-ink">
                      {typeName(d.clothingType)}
                      {forStock && (d.pieces || 1) > 1 ? ` × ${d.pieces} pieces` : ""}
                    </p>
                  </div>
                  {(d.images || []).length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {(d.images || []).map((im) => (
                        <a key={im.imageUrl} href={publicImageUrl(im.imageUrl, apiBaseUrl())} target="_blank" rel="noreferrer">
                          <img
                            src={publicImageUrl(im.imageUrl, apiBaseUrl())}
                            alt={im.caption || im.category || "Reference picture"}
                            className="h-24 w-24 rounded-control border border-line object-cover"
                          />
                        </a>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-ink-muted">No reference images.</p>
                  )}
                  <SpecSheet item={toPayloadItem(d) as OrderItem} />
                  {money && (
                    <GarmentPrice
                      draft={d}
                      stock={forStock}
                      estimate={quote?.data.enabled ? quote.data.garments[quote.keys.indexOf(d.key)] : null}
                      owner={Boolean(quote?.data.owner)}
                      onChange={(patch) =>
                        setDrafts((list) => list.map((row) => (row.key === d.key ? { ...row, ...patch } : row)))
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
            {money && (
              <p className="text-right text-base font-semibold tabular">
                {forStock ? "Stock value" : "Total"}{" "}
                {discountOn && offer ? (
                  <>
                    <s className="font-normal text-ink-muted">{formatMoney(agreed)}</s> {formatMoney(payable)}
                  </>
                ) : (
                  formatMoney(agreed)
                )}
              </p>
            )}
            {money && !forStock && quote && (
              <div className="flex flex-col items-end gap-1 text-right">
                <Button type="button" variant="secondary" disabled={!offer} onClick={() => setDiscountOn((v) => !v)}>
                  {discountOn && offer ? "Remove discount" : "Apply discount"}
                </Button>
                <p className="text-xs text-ink-muted">
                  {!offer
                    ? quote.data.discount.note
                    : discountOn
                      ? `${formatMoney(offer.amount)} off: ${offer.reasons.join(", ")}`
                      : `${formatMoney(offer.amount)} off available`}
                </p>
              </div>
            )}
            <div className="rounded-lg border border-line p-4">
              <p className="ui-label">Part labels</p>
              <p className="mt-1 text-xs text-ink-muted">
                Order and garment labels always print. Part labels are optional (wrist, body, lower body).
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {(
                  [
                    ["none", "No part labels"],
                    ["all", "All part labels"],
                    ["selected", "Selected part labels"]
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPartLabelMode(id)}
                    className={clsx(
                      "rounded-control px-3 py-2 text-sm",
                      partLabelMode === id ? "bg-accent text-white" : "bg-canvas text-ink-muted"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {partLabelMode === "selected" && (
                <ul className="mt-3 space-y-3">
                  {drafts.map((d) => {
                    const cfg = types.find(
                      (t) => t.label.toLowerCase() === d.clothingType.toLowerCase()
                    );
                    const codes = cfg?.partCodes?.length ? cfg.partCodes : [];
                    if (!codes.length || cfg?.itemKind === "accessory") {
                      return (
                        <li key={d.key} className="text-xs text-ink-muted">
                          {typeName(d.clothingType)}: no part labels
                        </li>
                      );
                    }
                    return (
                      <li key={d.key}>
                        <p className="text-sm font-medium text-ink">{typeName(d.clothingType)}</p>
                        <div className="mt-1 flex flex-wrap gap-2">
                          {codes.map((code) => {
                            const on = (d.selectedPartCodes || []).includes(code);
                            return (
                              <button
                                key={code}
                                type="button"
                                onClick={() =>
                                  setDrafts((list) =>
                                    list.map((row) =>
                                      row.key === d.key
                                        ? {
                                            ...row,
                                            selectedPartCodes: on
                                              ? (row.selectedPartCodes || []).filter((c) => c !== code)
                                              : [...(row.selectedPartCodes || []), code]
                                          }
                                        : row
                                    )
                                  )
                                }
                                className={clsx(
                                  "rounded-control px-2.5 py-1 text-xs font-mono",
                                  on ? "bg-accent text-white" : "bg-canvas text-ink-muted"
                                )}
                              >
                                {code}
                              </button>
                            );
                          })}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}

        {phase === "review" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Labeled label={forStock ? "Ready by" : "Due date"}>
              <input className="ui-input" type="date" required value={due} onChange={(e) => setDue(e.target.value)} />
            </Labeled>
            {!forStock && (
              <Labeled label="Fitting date (optional)">
                <input className="ui-input" type="date" value={fittingDate} max={due || undefined} onChange={(e) => setFittingDate(e.target.value)} />
              </Labeled>
            )}
            <Labeled label="Priority">
              <select className="ui-input" value={priority} onChange={(e) => setPriority(e.target.value as OrderPriority)}>
                <option value="NORMAL">Normal</option>
                <option value="RUSH">Rush</option>
                <option value="VIP">VIP</option>
              </select>
            </Labeled>
            {orderKind === "group" && (
              <div className="sm:col-span-2 space-y-2 text-sm text-ink-muted">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={useGroupDue} onChange={(e) => setUseGroupDue(e.target.checked)} />
                  Use group due date for this order
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={useGroupPriority}
                    onChange={(e) => setUseGroupPriority(e.target.checked)}
                  />
                  Use group priority for this order
                </label>
              </div>
            )}
            {money && !forStock && (
            <>
            <Labeled label="Deposit (whole order)">
              <input
                className="ui-input tabular"
                type="number"
                min={0}
                inputMode="numeric"
                value={deposit || ""}
                placeholder="0"
                onFocus={(e) => e.target.select()}
                onChange={(e) => setDeposit(Number(e.target.value) || 0)}
              />
            </Labeled>
            {deposit > 0 && (
              <Labeled label="Paid by">
                <select className="ui-input" value={depositMethod} onChange={(e) => setDepositMethod(e.target.value as PaymentMethod)}>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </Labeled>
            )}
            <div>
              <p className="ui-label">Order total / balance</p>
              <p className="mt-2 text-xl font-semibold tabular">
                {formatMoney(payable)} · {formatMoney(balance)} due
              </p>
            </div>
            </>
            )}
          </div>
        )}
      </div>

      <div className="flex justify-between">
        {phase === "customer" && (
          <>
            {orderKind === "group" && savedThisVisit.length > 0 && groupId ? (
              <Button type="button" variant="secondary" onClick={() => navigate(`/orders/groups/${groupId}`)}>
                Done — open the group
              </Button>
            ) : (
              <span />
            )}
            <Button
              type="button"
              disabled={!forStock && !customerId && !(customerName.trim() && customerPhone.trim())}
              onClick={() => {
                setGarmentWizard(drafts.length ? "list" : "category");
                setPhase("garments");
              }}
            >
              Continue
            </Button>
          </>
        )}
        {phase === "garments" && garmentWizard === "list" && (
          <>
            <Button type="button" variant="secondary" onClick={() => setPhase("customer")}>
              Back
            </Button>
            <Button type="button" disabled={!drafts.length} onClick={() => setPhase("review")}>
              Continue
            </Button>
          </>
        )}
        {phase === "garments" && garmentWizard === "category" && (
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (drafts.length) setGarmentWizard("list");
                else setPhase("customer");
              }}
            >
              Back
            </Button>
            <span />
          </>
        )}
        {phase === "garments" && garmentWizard === "options" && (
          <>
            <Button type="button" variant="secondary" onClick={() => setGarmentWizard("category")}>
              Back
            </Button>
            <Button type="button" disabled={!optionsReady()} onClick={continueFromOptions}>
              Continue
            </Button>
          </>
        )}
        {phase === "edit" && editing && (
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                const prev = prevEditStep(editing, editStep, hasPrevious, includeType);
                if (prev === "cancel") cancelEditing();
                else setEditStep(prev);
              }}
            >
              Back
            </Button>
            {editStep < LAST_EDIT_STEP ? (
              <Button
                type="button"
                disabled={!canEditNext()}
                onClick={() => setEditStep(nextEditStep(editing, editStep, hasPrevious, includeType))}
              >
                Continue
              </Button>
            ) : (
              <Button type="button" onClick={saveEditing}>
                {collectQueue.length
                  ? editing.itemKind === "accessory"
                    ? "Save accessory"
                    : "Save and next"
                  : editing.itemKind === "accessory"
                    ? "Save accessory"
                    : "Save garment"}
              </Button>
            )}
          </>
        )}
        {phase === "review" && (
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setGarmentWizard("list");
                setPhase("garments");
              }}
            >
              Back
            </Button>
            {orderKind === "group" ? (
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="secondary" disabled={busy || !drafts.length || !due} onClick={() => void create(false)}>
                  {busy ? "Saving…" : "Save & finish group"}
                </Button>
                <Button type="button" disabled={busy || !drafts.length || !due} onClick={() => void create(true)}>
                  {busy
                    ? "Saving…"
                    : !due
                      ? "Set a due date first"
                      : `Save ${customerName || customer?.name || "this person"} & add next person`}
                </Button>
              </div>
            ) : (
              <Button type="button" disabled={busy || !drafts.length || !due} onClick={() => void create()}>
                {busy
                  ? "Creating…"
                  : !due
                    ? forStock
                      ? "Set a ready-by date first"
                      : "Set a due date first"
                    : forStock
                      ? `Make for stock · ${stockPieces} piece${stockPieces === 1 ? "" : "s"}`
                      : `Create order · ${drafts.length} garment${drafts.length === 1 ? "" : "s"}`}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ChipRow({
  options,
  value,
  onPick
}: {
  options: string[];
  value: string;
  onPick: (v: string) => void;
}) {
  return (
    <div className="mb-2 flex flex-wrap gap-1.5">
      {options.map((opt) => {
        const on = value.trim().toLowerCase() === opt.toLowerCase();
        return (
          <button
            key={opt}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(on ? "" : opt)}
            className={clsx(
              "min-h-10 rounded-control px-3 py-1.5 text-sm",
              on ? "bg-accent text-white" : "bg-canvas text-ink-muted hover:text-ink"
            )}
          >
            {opt}
          </button>
        );
      })}
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <p className="ui-label">{label}</p>
      {children}
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-2">
      <dt className="text-ink-muted">{k}</dt>
      <dd className="font-medium text-ink">{v}</dd>
    </div>
  );
}
