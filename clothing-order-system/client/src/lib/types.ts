export type UserRole =
  | "owner"
  | "admin"
  | "manager"
  | "reception"
  | "cutter"
  | "tailor"
  | "embroiderer"
  | "finisher"
  | "packer"
  | "delivery";

export type NeckType = "V-shape" | "square" | "oval";
export type HandType = "wide" | "normal";
export type SizeCategory = "adult" | "kids" | "baby";
export type ProductionStatus =
  | "pending"
  | "cutting"
  | "stitching"
  | "finishing"
  | "completed"
  | "ready_to_pack"
  | "ready_for_pickup"
  | "delivered";

export type ProductionStage =
  | "RECEIVED"
  | "CUTTING"
  | "SEWING"
  | "SEWING_CUTTING"
  | "DESIGN"
  | "EMBROIDERY"
  | "FINAL_SEWING"
  | "FINISHING"
  | "FRINGE_TWISTING"
  | "OFF_SITE"
  | "PACKAGING"
  | "READY"
  | "SHOWROOM"
  | "DELIVERED";

export type OrderPriority = "NORMAL" | "RUSH" | "VIP";

export type StaffRole = "TAILOR" | "EMBROIDERER" | "FINISHER" | "CUTTER" | "PACKER" | "MANAGER";
export type StaffStatus = "AVAILABLE" | "BUSY" | "OFF_DUTY";

export interface OrderItemImage {
  _id?: string;
  orderItemId?: string;
  imageUrl: string;
  caption?: string;
  category?: string;
  sortOrder?: number;
  uploadedAt?: string;
}

export interface StageCheckpoint {
  _id: string;
  orderItemId: string;
  stage: ProductionStage;
  checkedInAt: string;
  checkedInByStaffId?: string | null;
  checkedOutAt?: string | null;
  checkedOutByStaffId?: string | null;
  notes?: string;
}

export type ItemKind = "garment" | "accessory" | "part";
export type ClothingAudience = "men" | "women" | "kids_boy" | "kids_girl";
export type ItemSetChoice = "shirt" | "trouser" | "both" | "belt" | "netela" | "garment";
export type PartLabelMode = "none" | "all" | "selected";

export type EmbroideryType = "neck_wrists" | "neck_wrists_bottom" | "full" | "netela_border" | "custom";
export type EmbroideryDensity = "light" | "normal" | "heavy";

export interface OrderItem {
  _id?: string;
  /** Pay specs: what the embroidery is (sets the embroiderer's and designer's pay). */
  embroideryType?: EmbroideryType | "";
  embroideryWidthCm?: number | null;
  embroideryLengthCm?: number | null;
  embroideryDensity?: EmbroideryDensity | "";
  clothingCode: string;
  clothingType: string;
  fabricType: string;
  color: string;
  innerFabricColor?: string;
  ownFabric?: boolean;
  waitingFor?: string;
  /** "Alteration: …" while the garment is back for one. */
  alteration?: string;
  tiletColor?: string;
  tiletPattern?: string;
  /** Who wears it, when not the customer. */
  wearerName?: string;
  /** Netela length: full | short. */
  length?: "" | "full" | "short";
  quantity: number;
  notes: string;
  neckType: NeckType;
  handType: HandType;
  size: SizeCategory;
  audience?: ClothingAudience | "";
  setChoice?: ItemSetChoice | "";
  /** @deprecated use images */
  imagePath?: string;
  images?: OrderItemImage[];
  productionDays: number;
  unitPrice: number;
  lineTotal?: number;
  difficultyLevel?: number;
  barcodeValue?: string;
  /** Short printable code (ORD-293-1). Stored barcodeValue may still be legacy. */
  labelBarcode?: string;
  barcodeGeneratedAt?: string;
  stageCheckpoints?: StageCheckpoint[];
  /** Pre-cut size the cutter takes. */
  fabricSize?: string | null;
  measurements?: {
    gender: "female" | "male" | "kids";
    vest?: string;
    height?: string;
    breast?: string;
    waist?: string;
    shoulder?: string;
    arm?: string;
    chest?: string;
    /** Trouser length. */
    inseam?: string;
    neck?: string;
    armhole?: string;
    wrist?: string;
    /** Upper arm (muscle width). */
    bicep?: string;
    thigh?: string;
    /** Patlet: waist to crotch. */
    rise?: string;
    /** Veil: trouser bottom opening. */
    hem?: string;
    /** Dress: shoulder to waist. */
    bodiceLength?: string;
    /** Dress: waist to foot. */
    skirtLength?: string;
  };
  currentStage?: ProductionStage | null;
  /** Order list: scanned out of currentStage, waiting for the next step. */
  stageDone?: boolean;
  nextStage?: ProductionStage | null;
  boardStatus?: "waiting" | "assigned" | "distributed" | "received" | "in_progress" | "off_site" | "unassigned" | null;
  workerName?: string | null;
  /** Who did each step of this garment (and its parts), kept after delivery. */
  doneBy?: Array<{ stage: string; name: string }>;
  itemKind?: ItemKind;
  parentItemId?: string | null;
  partCode?: string;
  itemIndex?: number;
  assembledAt?: string | null;
  /** Given to the customer (part delivery, or with the whole order). */
  handedOverAt?: string | null;
  offSiteStages?: string[];
  printPartLabel?: boolean;
  /** Made entirely by an outside maker (trouser). */
  outsourced?: boolean;
  /** Outsourced and not back yet: no label until it returns. */
  awaitingMaker?: boolean;
  offSiteTrip?: OffSiteTrip | null;
  parts?: OrderItem[];
  readyForAssembly?: boolean;
}

export interface CustomerSummary {
  _id: string;
  name: string;
  phone: string;
  secondaryPhone?: string;
  email?: string;
  address?: string;
  notes?: string;
  /** Close customer: may take garments before paying in full. */
  trusted?: boolean;
}

export interface Order {
  cancelledAt?: string | null;
  cancelReason?: string;
  fittingDate?: string | null;
  priceChanges?: Array<{ at: string; from: number; to: number; reason: string; by: string }>;
  /** Set on a repeated save: the order the first one made. */
  replayed?: boolean;
  /** Made for ready-made stock (no customer). */
  forStock?: boolean;
  /** Ready-made batch name, shown instead of a customer. */
  batchName?: string;
  _id: string;
  orderId: string;
  customerId?: string;
  customer?: CustomerSummary | null;
  /** Hydrated convenience fields */
  customerName: string;
  customerPhone: string;
  items: OrderItem[];
  groupCode?: string;
  groupId?: string | null;
  group?: {
    _id: string;
    name: string;
    responsibleName?: string;
    responsiblePhone?: string;
    sharedDueDate?: string | null;
    sharedPriority?: string | null;
  } | null;
  requiredCompletionDate: string;
  estimatedProductionCompletion?: string;
  productionStatus: ProductionStatus;
  priority?: OrderPriority;
  totalAgreedPrice?: number;
  discountAmount?: number;
  discountReasons?: string[];
  depositPaid?: number;
  balanceRemaining?: number;
  totalRevenue?: number;
  barcodeValue?: string;
  barcodeGeneratedAt?: string;
  notes?: string;
  partLabelMode?: PartLabelMode;
  packedAt?: string | null;
  completion?: { completed: number; total: number; readyToPack: boolean };
  createdAt: string;
  updatedAt: string;
}

export interface Measurement {
  _id: string;
  customerId: string;
  category?: string;
  chest?: number;
  waist?: number;
  hip?: number;
  shoulder?: number;
  sleeveLength?: number;
  inseam?: number;
  neck?: number;
  notes?: string;
  fields?: Record<string, string | number | null>;
  recordedAt: string;
}

export interface Customer extends CustomerSummary {
  orderCount?: number;
  lastOrderDate?: string | null;
  outstandingBalance?: number;
  activeGarmentCount?: number;
  createdAt?: string;
  updatedAt?: string;
  measurements?: Measurement[];
  orders?: Array<{
    _id: string;
    orderId: string;
    cancelledAt?: string | null;
    productionStatus: ProductionStatus;
    priority?: OrderPriority;
    totalAgreedPrice?: number;
    depositPaid?: number;
    requiredCompletionDate: string;
    createdAt: string;
    items?: OrderItem[];
  }>;
}

export interface Staff {
  _id: string;
  name: string;
  phone: string;
  role: StaffRole;
  status: StaffStatus;
  skillLevel: number;
  active: boolean;
  skills?: ProductionStage[];
  skillDetails?: Array<{ stage: ProductionStage; level: number }>;
  createdAt?: string;
  activeAssignmentCount?: number;
  completedAssignmentCount?: number;
  overdueAssignmentCount?: number;
  strongestStage?: ProductionStage | null;
  strongestLevel?: number;
  presence?: "idle" | "assigned" | "handed_over" | "received" | "in_progress";
  currentGarment?: {
    clothingType: string;
    barcodeValue: string;
    stage: string;
    customerName: string | null;
    orderId: string;
  } | null;
}

export interface AuthUser {
  id: string;
  email: string;
  username?: string;
  name: string;
  role: UserRole;
}

export interface DashboardSummary {
  totalOrders: number;
  completedOrders: number;
  delayedOrders: number;
  totalRevenue: number;
  byStatus: Record<string, number>;
  byClothingType: Record<string, number>;
  mostOrderedClothingType: { type: string; quantity: number } | null;
}

/** Workstation work a staff member can be skilled in (states/locations are not skills). */
export const SKILL_STAGES: ProductionStage[] = ["SEWING_CUTTING", "DESIGN", "EMBROIDERY", "FINAL_SEWING", "FINISHING"];

export const PRODUCTION_STAGES: ProductionStage[] = [
  "RECEIVED",
  "SEWING_CUTTING",
  "DESIGN",
  "EMBROIDERY",
  "FINAL_SEWING",
  "FINISHING",
  "OFF_SITE",
  "SHOWROOM",
  "PACKAGING",
  "DELIVERED"
];

/** Off-site trip: who took the garment is free text, not a staff record. */
export interface OffSiteTrip {
  checkpointId?: string;
  sentAt?: string;
  returnedAt?: string | null;
  handlerName: string;
  handlerPhone: string;
  expectedReturnAt?: string | null;
  overdue?: boolean;
}

export interface NextMove {
  kind: "receive" | "start" | "transfer" | "send" | "back" | "parts" | "none";
  received: boolean;
  fromStage: string | null;
  toStage: string | null;
  toOffSite: boolean;
  offSiteFor: string[];
  needsWorker: boolean;
  worker: { _id: string; name: string; status?: string; busy?: boolean; pile?: number } | null;
  suggested: boolean;
  /** At a worker now: working on it, or waiting in their pile. */
  holder?: {
    _id: string;
    name: string;
    started: boolean;
    pilePosition: number | null;
    workingOn: string | null;
  } | null;
  parts: { total: number; ready: number; codes: string[] } | null;
  /** A part whose own steps end here: it goes back to the manager to wait for the other parts. */
  partDone?: boolean;
  /** A part whose garment is still being made whole (the shirt out for cutting). */
  waitsForWhole?: string[];
}

/** One step of a garment's worker plan (who does it). */
export interface PlanStep {
  stage: string;
  state: "done" | "now" | "next" | "later";
  /** Given to the worker but still in their pile. */
  waiting?: boolean;
  offSite: boolean;
  staff: { _id: string; name: string; status?: string } | null;
  mixed: boolean;
  partCodes: string[];
}

export interface ScanDetails {
  scanKind?: "item" | "order";
  customer: CustomerSummary | null;
  item: {
    itemKind?: string;
    waitingFor?: string;
    alteration?: string;
    ownFabric?: boolean;
    _id: string;
    clothingCode: string;
    clothingType: string;
    fabricType: string;
    color: string;
    size: string;
    audience?: string;
    length?: string;
    setChoice?: string;
    embroideryType?: EmbroideryType | "";
    embroideryWidthCm?: number | null;
    embroideryLengthCm?: number | null;
    embroideryDensity?: EmbroideryDensity | "";
    neckType: string;
    handType: string;
    notes: string;
    quantity: number;
    measurements?: OrderItem["measurements"];
    difficultyLevel?: number;
    barcodeValue?: string;
    labelBarcode?: string;
    unitPrice?: number;
    images: OrderItemImage[];
    offSiteStages?: string[];
  } | null;
  group: {
    groupCode: string;
    groupId?: string | null;
    name?: string;
    responsibleName?: string;
    responsiblePhone?: string;
    otherOrdersSharingGroup: number;
    otherItemsSharingGroup: number;
  };
  order: {
    cancelled?: boolean;
    orderId: string;
    _id: string;
    /** Ready-made piece for the shop (no customer). */
    forStock?: boolean;
    productionStatus: ProductionStatus;
    priority?: OrderPriority;
    createdAt?: string;
    barcodeValue?: string;
    packedAt?: string | null;
    siblingItems: Array<{
      _id: string;
      clothingType: string;
      clothingCode: string;
      barcodeValue?: string;
      currentStage: ProductionStage | null;
      isCurrent: boolean;
      handedOverAt?: string | null;
    }>;
  };
  pricing: {
    totalAgreedPrice: number;
    depositPaid: number;
    balanceRemaining: number;
  };
  timing: {
    requiredCompletionDate: string;
    daysRemaining: number | null;
    overdue: boolean;
    currentStage: ProductionStage | null;
    nextExpectedStage: ProductionStage;
    stageSequence: ProductionStage[];
  };
  production?: {
    action: "check_in" | "check_out" | "pack" | "deliver" | "blocked" | "done";
    actionStage: ProductionStage;
    boardStatus?: "waiting" | "assigned" | "distributed" | "received" | "in_progress" | "off_site";
    nextAction?: { code: string; label: string; stage: ProductionStage };
    stageStates: StageState[];
    assignment?: {
      _id: string;
      stage: string;
      assignedAt: string;
      distributedAt?: string | null;
      receivedAt?: string | null;
      staff?: { _id: string; name: string; role: string; status: string } | null;
    } | null;
    assignmentChain?: Array<{
      stage: ProductionStage;
      status: "waiting" | "assigned" | "in_progress" | "completed";
      staff?: { _id: string; name: string; role: string; status: string } | null;
    }>;
    workstation?: {
      stage: ProductionStage;
      label: string;
      workers: Array<{ _id: string; name: string; role: string; status: string }>;
    };
    currentWorker?: { _id: string; name: string; role: string; status: string } | null;
    nextWorker?: { _id: string; name: string; role: string; status: string } | null;
    nextStage?: ProductionStage;
    location?: string;
    locationKind?: "in_shop" | "off_site" | "order";
    offSite?: boolean;
    returnStage?: ProductionStage | null;
    offSiteTrip?: OffSiteTrip | null;
    offSiteTrips?: OffSiteTrip[];
    offSiteStages?: string[];
    offSiteOptions?: {
      sendNextStage: ProductionStage | null;
      plannedStages: ProductionStage[];
    };
    managerCommand?: string;
    allowedActions?: Array<{ code: string; label: string }>;
    /** The one main thing to do with this garment now (see server nextMove.js). */
    move?: NextMove;
    plan?: PlanStep[];
    incompleteItems?: Array<{
      _id: string;
      clothingType: string;
      barcodeValue?: string;
      currentStage?: ProductionStage | null;
    }>;
    history?: Array<{
      at: string;
      action: string;
      stage: string;
      checkedInAt?: string;
      checkedOutAt?: string | null;
      notes?: string;
      staffName?: string | null;
    }>;
  };
}

export interface StaffRanking {
  staff: {
    _id: string;
    name: string;
    phone: string;
    role: StaffRole;
    status: StaffStatus;
    skillLevel: number;
    activeAssignmentCount: number;
  };
  scores: {
    urgencyScore: number;
    skillMatchScore: number;
    availabilityScore: number;
    priorityScore: number;
    rankedScore: number;
  };
  reason: string;
  reasons?: Array<{ ok: boolean; code: string; label: string }>;
  summary?: string;
}

export interface StageState {
  stage: ProductionStage;
  /** Who did (or is doing) this step, from the scans; kept after delivery. */
  doneBy?: string | null;
  status: "completed" | "in_progress" | "waiting" | "next" | "skipped" | "blocked" | "off_site";
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  durationMs?: number | null;
  waitingMs?: number | null;
  open?: boolean;
  isCurrent?: boolean;
  overdue?: boolean;
  assigned?: boolean;
  assignedTo?: string | null;
  handoverStatus?: "assigned" | "handed_over" | "received" | null;
  notes?: string;
  checkedInBy?: { _id: string; name: string; role: string } | null;
  checkedOutBy?: { _id: string; name: string; role: string } | null;
  offSite?: boolean;
}

export interface TimelineEntry {
  _id: string;
  stage: ProductionStage;
  checkedInAt: string;
  checkedOutAt?: string | null;
  notes?: string;
  checkedInBy?: { _id: string; name: string; role: string } | null;
  checkedOutBy?: { _id: string; name: string; role: string } | null;
  durationMs?: number | null;
  open: boolean;
}

export interface ClothingTypeConfig {
  _id: string;
  key: string;
  label: string;
  stageSequence: ProductionStage[];
  includesEmbroidery: boolean;
  itemKind?: ItemKind;
  partCodes?: string[];
  offSiteStages?: string[];
  compactLabel?: boolean;
  measurementProfile?: string;
  /** false = hidden from new-order pickers (kept for old orders). */
  active?: boolean;
}

export interface DashboardOperations {
  today: {
    orders: number;
    dueToday: number;
    overdue: number;
    inProduction: number;
    ready: number;
  };
  production: Record<
    string,
    {
      waiting: number;
      assigned: number;
      distributed: number;
      received?: number;
      inProgress: number;
      total: number;
    }
  >;
  distribution: {
    unassigned: number;
    awaitingDistribution: number;
    handedOver?: number;
    received?: number;
    assigned: number;
    inProgress: number;
  };
  staff: { available: number; busy: number; unavailable: number; overloaded: number };
  urgent: Array<{
    orderId: string;
    itemId: string;
    clothingType: string;
    customerName: string;
    nextStage: string;
    priority: string;
    daysRemaining: number | null;
    overdue: boolean;
    boardStatus?: string;
    workerName?: string | null;
    barcodeValue?: string;
  }>;
  floor?: Array<{
    itemId: string;
    barcodeValue: string;
    clothingType: string;
    clothingCode?: string;
    customerName: string;
    orderId: string;
    stage: string | null;
      boardStatus:
    | "waiting"
    | "assigned"
    | "distributed"
    | "received"
    | "in_progress"
    | "off_site"
    | "to_send"
    | "waiting_parts"
    | "ready_for_assembly";
  itemKind?: string;
  partCode?: string;
  parentItemId?: string | null;
  /** Garment made as parts: progress of its parts (only before assembly). */
  parts?: {
    total: number;
    ready: number;
    parts: Array<{ itemId: string; partCode: string; ready: boolean; stage: string | null; inProgress: boolean }>;
  } | null;
  readyForAssembly?: boolean;
    workerName: string | null;
    overdue: boolean;
    priority: OrderPriority;
    daysRemaining: number | null;
  }>;
  needsAssignment?: Array<{
    itemId: string;
    orderId: string;
    clothingType: string;
    customerName: string;
    nextStage: string;
    barcodeValue?: string;
    daysRemaining: number | null;
    overdue: boolean;
  }>;
  recentlyReceived?: Array<{
    itemId: string;
    orderId: string;
    clothingType: string;
    customerName: string;
    nextStage: string;
    workerName: string | null;
    barcodeValue?: string;
  }>;
  waitingAtWorkstation?: Array<{
    itemId: string;
    orderId: string;
    clothingType: string;
    customerName: string;
    nextStage: string;
    workerName: string | null;
    barcodeValue?: string;
    boardStatus?: string;
  }>;
  workerQueues?: Array<{ _id: string; name: string; queued: number; status: string }>;
}

export interface OrderGroup {
  _id: string;
  name: string;
  description?: string;
  responsibleName?: string;
  responsiblePhone?: string;
  sharedDueDate?: string | null;
  sharedPriority?: string | null;
  notes?: string;
  orderCount?: number;
  readyCount?: number;
  inProductionCount?: number;
  outstanding?: number;
  earliestDue?: string | null;
  status?: string;
  orders?: Order[];
}

export interface DashboardBusiness {
  range: string;
  from: string;
  to: string;
  organization: string;
  kpis: {
    /** Money received in the period (same as received). */
    revenue: number;
    received?: number;
    /** What new orders in the period are worth. */
    orderValue?: number;
    receivedByMethod?: Record<string, number>;
    orders: number;
    customers: number;
    totalCustomers: number;
    averageOrderValue: number;
    outstanding: number;
    ready: number;
  };
  trend: Array<{ period: string; revenue: number; orderValue?: number; orders: number }>;
  statusDistribution: Array<{ status: string; count: number }>;
  payment: { paid: number; outstanding: number; outstandingAmount: number };
  topCustomers: Array<{ customerId: string; name: string; revenue: number; orders: number }>;
  completedToday: number;
  avgStageTurnaroundMs: number | null;
  activity: Array<{
    _id: string;
    action: string;
    orderId: string;
    notes: string;
    createdAt: string;
    userName: string | null;
  }>;
}

export interface QueueItem {
  waitingFor?: string;
  itemId: string;
  /** Group order this person's order belongs to. */
  group?: { _id: string; name: string } | null;
  /** 1-based position of the garment in its order. */
  itemIndex?: number;
  /** Part already joined into its garment. */
  assembledAt?: string | null;
  barcodeValue: string;
  clothingType: string;
  clothingCode: string;
  difficultyLevel?: number;
  orderId: string;
  productionStatus: ProductionStatus;
  priority: OrderPriority;
  requiredCompletionDate: string;
  daysRemaining: number | null;
  overdue: boolean;
  customer: CustomerSummary | null;
  currentStage: ProductionStage | null;
  nextStage: ProductionStage;
  openStage?: string | null;
  location?: "in_shop" | "off_site";
  offSite?: boolean;
  offSiteTrip?: OffSiteTrip | null;
  boardStatus:
    | "waiting"
    | "assigned"
    | "distributed"
    | "received"
    | "in_progress"
    | "off_site"
    | "to_send"
    | "waiting_parts"
    | "ready_for_assembly";
  itemKind?: string;
  partCode?: string;
  parentItemId?: string | null;
  /** Garment made as parts: progress of its parts (only before assembly). */
  parts?: {
    total: number;
    ready: number;
    parts: Array<{ itemId: string; partCode: string; ready: boolean; stage: string | null; inProgress: boolean }>;
  } | null;
  readyForAssembly?: boolean;
  /** Where it physically is: new | storage (just received) | ready (scanned out of a step) | a stage | OFF_SITE | done. */
  place?: string;
  /** Last step it was scanned out of ("PARTS" when every part is done). */
  lastDone?: string | null;
  received?: boolean;
  inProgress?: boolean;
  assignment?: {
    _id: string;
    stage: string;
    assignedAt: string;
    distributedAt?: string | null;
    receivedAt?: string | null;
    staff?: { _id: string; name: string; role: string; status: string; skillLevel: number } | null;
  } | null;
  recommended?: StaffRanking | null;
  labelBarcode?: string;
  path?: Array<{ stage: ProductionStage; status: string; staffName?: string | null; offSite?: boolean }>;
  /** Top-level garments only: who does each step. */
  plan?: PlanStep[] | null;
  /** Worker who has it now at a station. */
  holder?: { _id: string; name: string } | null;
  /** At a worker: true = working on it, false = in their pile. */
  started?: boolean | null;
  pilePosition?: number | null;
}

export interface ProductionQueue {
  generatedAt: string;
  summary: {
    itemsWaiting: number;
    itemsAssigned: number;
    itemsDistributed: number;
    itemsReceived?: number;
    itemsInProgress: number;
    itemsAway?: number;
    itemsToSend?: number;
    itemsWaitingForParts?: number;
    overdueItems: number;
    todayCreated: number;
    dueToday: number;
    overdueOrders: number;
    inProduction: number;
    ready: number;
  };
  staff: {
    available: number;
    busy: number;
    unavailable: number;
    overloaded: number;
    workers: Staff[];
  };
  byStage: Record<
    string,
    {
      stage: string;
      waiting: number;
      assigned: number;
      distributed: number;
      inProgress: number;
      items: QueueItem[];
    }
  >;
  items: QueueItem[];
}
