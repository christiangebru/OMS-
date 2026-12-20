/**
 * Roles without "money.view" (the manager) never receive prices, balances or
 * payments, and cannot change them: the server strips them from every JSON
 * response and from incoming request bodies. Done once, here, so no route can
 * forget it.
 */

/** Always money, whatever the value. */
const MONEY_KEYS = new Set([
  "totalAgreedPrice",
  "depositPaid",
  "depositMethod",
  "totalRevenue",
  "unitPrice",
  "lineTotal",
  "balance",
  "payments",
  "amount",
  "revenue",
  "orderValue",
  "averageOrderValue",
  "receivedByMethod",
  "money",
  "owed",
  "owedOrders",
  "owedAfterHandover",
  "oldestOwed",
  "outstandingAmount",
  "lastPaymentAt",
  "paidTotal",
  "pricing",
  "balanceRemaining",
  "outstandingBalance",
  "saleTotal",
  "soldPrice",
  "fabricCost",
  "listPrice",
  "lowestPrice",
  "discountAmount",
  "discountPercent",
  "discountReasons",
  "priceChanges"
]);

/** Money only when the value is a number ("paid" / "outstanding" are also used as counts or flags elsewhere). */
const NUMERIC_MONEY_KEYS = new Set(["paid", "outstanding"]);

export function stripMoney(value, depth = 0) {
  if (depth > 40 || value == null || typeof value !== "object") return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map((v) => stripMoney(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (MONEY_KEYS.has(k)) continue;
    if (NUMERIC_MONEY_KEYS.has(k) && typeof v === "number") continue;
    out[k] = stripMoney(v, depth + 1);
  }
  return out;
}

/** Wrap res.json and clean req.body for one request. */
export function applyMoneyRedaction(req, res) {
  if (req.body && typeof req.body === "object") req.body = stripMoney(req.body);
  const json = res.json.bind(res);
  res.json = (body) => json(stripMoney(body));
}
