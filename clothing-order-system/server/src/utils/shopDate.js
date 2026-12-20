/** The workshop's day: Addis Ababa is UTC+3 all year. */
const SHOP_OFFSET_MS = 3 * 60 * 60 * 1000;

export function shopDate(at = new Date()) {
  return new Date(new Date(new Date(at).getTime() + SHOP_OFFSET_MS).toISOString().slice(0, 10));
}
