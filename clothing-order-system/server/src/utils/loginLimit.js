/*
 * Wrong passwords are limited: per login from one address, per address, and per
 * login from anywhere. Kept in memory (one server); a restart clears it.
 */
const WINDOW_MS = 15 * 60 * 1000;
const LIMITS = { pair: 8, address: 60, login: 40 };
const MAX_KEYS = 5000;
const wrong = new Map();

/** The visitor's address. Render sits behind Cloudflare, which sets this header itself. */
const addressOf = (req) => String(req.headers["cf-connecting-ip"] || req.ip || "");

function keysFor(req, login) {
  const address = addressOf(req);
  return { pair: `p:${login}|${address}`, address: `a:${address}`, login: `l:${login}` };
}

function live(key) {
  const entry = wrong.get(key);
  if (entry && Date.now() - entry.since < WINDOW_MS) return entry;
  wrong.delete(key);
  return null;
}

/** Counted before the password is checked, so many tries at once cannot slip past. False = answered 429. */
export function mayTryPassword(req, res, login) {
  const keys = keysFor(req, login);
  const full = Object.entries(keys).map(([kind, key]) => ({ kind, entry: live(key) })).filter(({ kind, entry }) => entry && entry.count >= LIMITS[kind]);
  if (full.length) {
    const minutes = Math.max(1, ...full.map(({ entry }) => Math.ceil((entry.since + WINDOW_MS - Date.now()) / 60000)));
    res.set("Retry-After", String(minutes * 60));
    res.status(429).json({ message: `Too many wrong passwords. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.` });
    return false;
  }
  for (const key of Object.values(keys)) {
    const entry = live(key);
    if (entry) entry.count += 1;
    else wrong.set(key, { count: 1, since: Date.now() });
  }
  while (wrong.size > MAX_KEYS) wrong.delete(wrong.keys().next().value);
  return true;
}

/** The password was right: this try does not count, and the person starts afresh here. */
export function passwordWasRight(req, login) {
  const keys = keysFor(req, login);
  wrong.delete(keys.pair);
  for (const key of [keys.address, keys.login]) {
    const entry = live(key);
    if (entry) entry.count -= 1;
  }
}

export const clearLoginLimits = () => wrong.clear();
