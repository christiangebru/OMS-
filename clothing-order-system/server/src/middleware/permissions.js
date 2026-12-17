import { UserRole } from "../constants/production.js";

/**
 * Capability matrix. The owner always passes.
 * Staff floor identities (Staff model) are separate from login roles (User.role).
 *
 *  owner     – everything, including business money totals
 *  admin     – logins, settings, orders and the workshop; order balances but no business totals
 *  manager   – the workshop only: no prices, balances or payments
 *  reception – "Staff": front desk; order balances, no staff data, no assignment
 * Worker roles (cutter, tailor…) are reserved; their rights are unchanged.
 */
const WORKERS = ["cutter", "tailor", "embroiderer", "finisher", "packer", "delivery"];

export const CAPABILITIES = {
  "orders.read": UserRole,
  "orders.write": ["admin", "manager", "reception"],
  "orders.delete": ["admin"],
  "customers.read": UserRole,
  "customers.write": ["admin", "manager", "reception"],
  "staff.read": ["admin", "manager", ...WORKERS],
  "staff.write": ["admin", "manager"],
  "distribution": ["admin", "manager"],
  "dashboard": ["admin", "manager", "reception"],
  "scan": UserRole,
  "labels": ["admin", "manager", "packer", "reception"],
  "users.manage": ["admin"],
  /** Prices, balances and payments of single orders and customers. */
  "money.view": ["admin", "reception"],
  /** Business totals: revenue, cash in, everything owed, reports. */
  "money.totals": [],
  "payments.write": ["admin", "reception"],
  "payments.delete": ["admin"],
  /** Change a ready-made piece's sale price and specs from the Scanner (owner + admin). */
  "readymade.edit": ["admin"],
  /** Workers' pay: price lists, pay logs, payments, payday (owner only). */
  "payroll": [],
  /** Margin, general costs and fabric prices behind the estimator (owner only). */
  "pricing": []
};

export function hasCapability(role, capability) {
  if (!role) return false;
  if (role === "owner") return true;
  const allowed = CAPABILITIES[capability];
  return Array.isArray(allowed) && allowed.includes(role);
}

export function requireCapability(capability) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ message: "Unauthorized" });
    if (!hasCapability(req.user.role, capability)) {
      return res.status(403).json({
        message: `Forbidden: missing ${capability}`
      });
    }
    next();
  };
}
