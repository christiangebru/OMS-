/**
 * The unfinished new order, kept on this device so a reload, a phone call or a
 * dropped connection doesn't lose it. One per login.
 */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const keyFor = (userId: string) => `loom.newOrder.${userId}`;

export function loadOrderDraft<T>(userId: string): T | null {
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(userId)) || "null");
    return saved && Date.now() - saved.savedAt < WEEK_MS ? (saved.data as T) : null;
  } catch {
    return null;
  }
}

export function saveOrderDraft(userId: string, json: string) {
  try {
    localStorage.setItem(keyFor(userId), `{"savedAt":${Date.now()},"data":${json}}`);
  } catch {
    /* storage full or blocked: the order still works, it just isn't kept */
  }
}

export function clearOrderDraft(userId: string) {
  localStorage.removeItem(keyFor(userId));
}
