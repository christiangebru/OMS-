/** The workshop's day: Addis Ababa is UTC+3 all year. */
const SHOP_OFFSET_MS = 3 * 60 * 60 * 1000;

export function shopDate(at = new Date()) {
  return new Date(new Date(new Date(at).getTime() + SHOP_OFFSET_MS).toISOString().slice(0, 10));
}

const refuse = (message) => {
  throw Object.assign(new Error(message), { status: 400 });
};

/** Due and fitting dates are plain days: none can be before the day the order was taken. */
export function checkOrderDates({ due, fitting }, takenAt = new Date()) {
  const taken = shopDate(takenAt);
  if (due && new Date(due) < taken) refuse("The due date can't be before the order date.");
  if (fitting && new Date(fitting) < taken) refuse("The fitting date can't be before the order date.");
}

/** Money for an order is received between the day it was taken and today. */
export function checkPaidAt(paidAt, takenAt) {
  if (!paidAt) return;
  const day = shopDate(paidAt);
  if (day < shopDate(takenAt)) refuse("The payment date can't be before the order date.");
  if (day > shopDate()) refuse("The payment date can't be after today.");
}
