/**
 * Pure auth-restore planner. AuthProvider applies this result. Only the server
 * saying no (401) ends a session; when it cannot be reached the person stays
 * signed in and AuthProvider asks again after retryDelay().
 *
 * Last-known user is cached next to the JWT so returning visits can render
 * the shop immediately while GET /api/auth/me refreshes in the background.
 */

export const AUTH_TOKEN_KEY = "token";
export const AUTH_USER_CACHE_KEY = "authUser";

function safeStorage(storage) {
  if (storage) return storage;
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

/** @param {unknown} raw */
export function parseCachedAuthUser(raw) {
  if (!raw || typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof parsed.id === "string" &&
      parsed.id &&
      typeof parsed.email === "string" &&
      typeof parsed.name === "string" &&
      typeof parsed.role === "string"
    ) {
      return {
        id: parsed.id,
        email: parsed.email,
        name: parsed.name,
        role: parsed.role
      };
    }
  } catch {
    // ignore corrupt cache
  }
  return null;
}

export function readCachedAuthUser(storage) {
  const store = safeStorage(storage);
  if (!store || typeof store.getItem !== "function") return null;
  try {
    return parseCachedAuthUser(store.getItem(AUTH_USER_CACHE_KEY));
  } catch {
    return null;
  }
}

export function writeCachedAuthUser(user, storage) {
  const store = safeStorage(storage);
  if (!store || typeof store.setItem !== "function" || !user) return;
  const snapshot = parseCachedAuthUser(JSON.stringify(user));
  if (!snapshot) return;
  try {
    store.setItem(AUTH_USER_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // quota / private mode
  }
}

export function clearAuthSession(storage) {
  const store = safeStorage(storage);
  if (!store) return;
  try {
    if (typeof store.removeItem === "function") {
      store.removeItem(AUTH_TOKEN_KEY);
      store.removeItem(AUTH_USER_CACHE_KEY);
    }
  } catch {
    // ignore
  }
}

/**
 * First-paint auth state. Token + cached user → render the app immediately.
 * Token without a cache still blocks on /api/auth/me (existing spinner).
 *
 * @param {{ token?: string | null, cachedUser?: object | null }} [input]
 */
export function planAuthBoot(input = {}) {
  const token = input.token || null;
  const cachedUser = input.cachedUser || null;

  if (token && cachedUser) {
    return {
      loading: false,
      user: cachedUser,
      token,
      sessionError: null
    };
  }

  if (token) {
    return {
      loading: true,
      user: null,
      token,
      sessionError: null
    };
  }

  return {
    loading: false,
    user: null,
    token: null,
    sessionError: null
  };
}

/** Wait before asking again: 3s, 6s, 12s, 24s, then every 30s. */
export function retryDelay(attempt) {
  return Math.min(30_000, 3_000 * 2 ** Math.max(0, attempt));
}

/**
 * @param {{ token?: string | null, cachedUser?: object | null, result?: { ok: true, user: unknown } | { ok: false, error?: object } }} input
 */
export function planAuthRestore(input = {}) {
  const token = input.token || null;
  const result = input.result;

  if (!token) {
    return {
      loading: false,
      user: null,
      token: null,
      sessionError: null,
      clearToken: false,
      offline: false
    };
  }

  if (result && result.ok) {
    return {
      loading: false,
      user: result.user,
      token,
      sessionError: null,
      clearToken: false,
      offline: false
    };
  }

  if (result?.error?.status !== 401) {
    const cachedUser = input.cachedUser || null;
    return {
      // Nobody to show the app as yet: keep the waiting screen.
      loading: !cachedUser,
      user: cachedUser,
      token,
      sessionError: null,
      clearToken: false,
      offline: true
    };
  }

  return {
    loading: false,
    user: null,
    token: null,
    sessionError: "Your session expired. Please sign in again.",
    clearToken: true,
    offline: false
  };
}
