import type { UserRole } from "./types";

export type NavKey =
  | "dashboard"
  | "orders"
  | "customers"
  | "production"
  | "scan"
  | "distribution"
  | "staff"
  | "labels"
  | "offsite"
  | "owed"
  | "stock"
  | "showroom"
  | "users";

export const NAV_ITEMS: Array<{
  to: string;
  key: NavKey;
  label: string;
  group: "main" | "production" | "people";
  end?: boolean;
}> = [
  { to: "/", key: "dashboard", label: "Overview", group: "main", end: true },
  { to: "/orders", key: "orders", label: "Orders", group: "main" },
  { to: "/customers", key: "customers", label: "Customers", group: "main" },
  { to: "/owed", key: "owed", label: "Owed", group: "main" },
  { to: "/showroom", key: "showroom", label: "Showroom", group: "main" },
  { to: "/stock", key: "stock", label: "Ready-made", group: "main" },
  { to: "/production", key: "production", label: "Floor", group: "production" },
  { to: "/scan", key: "scan", label: "Scanner", group: "production" },
  { to: "/distribution", key: "distribution", label: "Assign", group: "production" },
  { to: "/labels", key: "labels", label: "Labels", group: "production" },
  { to: "/off-site", key: "offsite", label: "Off-site", group: "production" },
  { to: "/staff", key: "staff", label: "Staff", group: "people" },
  { to: "/users", key: "users", label: "Logins", group: "people" }
];

const ROLE_NAV: Record<UserRole, NavKey[]> = {
  owner: ["dashboard", "orders", "customers", "owed", "showroom", "stock", "production", "scan", "distribution", "staff", "labels", "offsite", "users"],
  admin: ["dashboard", "orders", "customers", "owed", "showroom", "stock", "production", "scan", "distribution", "staff", "labels", "offsite", "users"],
  // The manager runs the workshop and sees no money.
  manager: ["dashboard", "orders", "customers", "showroom", "stock", "production", "scan", "distribution", "staff", "labels", "offsite"],
  // "Staff": front desk + showroom.
  reception: ["dashboard", "showroom", "orders", "customers", "owed", "stock", "scan", "labels"],
  cutter: ["dashboard", "production", "scan", "orders"],
  tailor: ["dashboard", "production", "scan", "orders"],
  embroiderer: ["dashboard", "production", "scan", "orders"],
  finisher: ["dashboard", "production", "scan", "orders"],
  packer: ["dashboard", "production", "scan", "orders", "labels"],
  delivery: ["dashboard", "production", "scan", "orders"]
};

export const ROLE_STAGES: Partial<Record<UserRole, string[]>> = {
  cutter: ["CUTTING", "SEWING_CUTTING", "OFF_SITE"],
  tailor: ["SEWING", "SEWING_CUTTING", "FINAL_SEWING", "OFF_SITE"],
  embroiderer: ["DESIGN", "EMBROIDERY", "OFF_SITE"],
  finisher: ["FINISHING", "OFF_SITE"],
  packer: ["PACKAGING", "SHOWROOM", "READY", "OFF_SITE"],
  delivery: ["SHOWROOM", "READY", "DELIVERED", "PACKAGING"]
};

export function canSee(role: UserRole | undefined, key: NavKey) {
  if (!role) return false;
  return (ROLE_NAV[role] || ROLE_NAV.manager).includes(key);
}

/** Login roles, as people see them. */
export const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  reception: "Staff"
};

export function roleLabel(role?: string) {
  return (role && ROLE_LABELS[role]) || role || "";
}

/** Runs the workshop (assign, floor actions): owner, admin, manager. */
export function isManagerRole(role?: string) {
  return role === "owner" || role === "admin" || role === "manager";
}

/** Prices, balances and payments of single orders (the manager sees none). */
export function canSeeMoney(role?: string) {
  return role === "owner" || role === "admin" || role === "reception";
}

/** Can sell ready-made pieces and take payments (not the manager). */
export function hasSalesRights(role?: string) {
  return canSeeMoney(role);
}

/** Business totals: revenue, cash in, everything owed. */
export function canSeeTotals(role?: string) {
  return role === "owner";
}

export function isFloorRole(role?: string) {
  return Boolean(role && ROLE_STAGES[role as UserRole]);
}

export function canWriteStaff(role?: string) {
  return role === "owner" || role === "admin" || role === "manager";
}

export function canWriteOrders(role?: string) {
  return role === "owner" || role === "admin" || role === "manager" || role === "reception";
}

export function canDeleteOrders(role?: string) {
  return role === "owner" || role === "admin";
}

export function navForRole(role?: UserRole) {
  return NAV_ITEMS.filter((item) => canSee(role, item.key));
}
