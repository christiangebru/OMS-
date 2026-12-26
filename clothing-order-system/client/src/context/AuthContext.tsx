import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import { apiJson, ApiError } from "@/lib/api";
import { AUTH_RESTORE_TIMEOUT_MS } from "@/lib/fetchTimeout.js";
import {
  AUTH_TOKEN_KEY,
  clearAuthSession,
  planAuthBoot,
  planAuthRestore,
  readCachedAuthUser,
  retryDelay,
  writeCachedAuthUser
} from "@/lib/authRestore.js";
import type { AuthUser } from "@/lib/types";
import { declinedPasscode, forgetPasscode, passcodeFor, type SavedPasscode } from "@/lib/passcodes";

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  sessionError: string | null;
  /** The server could not be reached; still signed in, and asking again. */
  offline: boolean;
  /** `wantPasscode`: they asked for a passcode on the sign-in page, so offer it even after a "Not now". */
  login: (email: string, password: string, wantPasscode?: boolean) => Promise<void>;
  /** Sign in with this device's 4-digit code. */
  loginWithPasscode: (saved: SavedPasscode, code: string) => Promise<void>;
  /** Just signed in by password, and this device has no passcode yet. */
  offerPasscode: boolean;
  closeOffer: () => void;
  logout: (message?: string) => void;
  refreshMe: () => Promise<void>;
  /** Go on with a new token (the old one ended with the old password). */
  begin: (data: { token: string; user: AuthUser }) => void;
}

const AuthContext = createContext<AuthState | null>(null);

function readStoredToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

function initialAuth() {
  return planAuthBoot({
    token: readStoredToken(),
    cachedUser: readCachedAuthUser()
  });
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(
    () => initialAuth().user as AuthUser | null
  );
  const [token, setToken] = useState<string | null>(() => initialAuth().token);
  const [loading, setLoading] = useState(() => initialAuth().loading);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [offerPasscode, setOfferPasscode] = useState(false);
  /** How many times in a row the server could not be reached. */
  const [misses, setMisses] = useState(0);
  const offline = misses > 0;
  const restoreGen = useRef(0);

  const logout = useCallback((message?: string) => {
    restoreGen.current += 1;
    clearAuthSession();
    setOfferPasscode(false);
    setMisses(0);
    setToken(null);
    setUser(null);
    setLoading(false);
    if (typeof message === "string" && message) setSessionError(message);
  }, []);

  const refreshMe = useCallback(async () => {
    const gen = ++restoreGen.current;
    const t = readStoredToken();
    if (!t) {
      const planned = planAuthRestore({ token: null });
      setMisses(0);
      setUser(planned.user);
      setLoading(planned.loading);
      return;
    }
    try {
      const data = await apiJson<{ user: AuthUser }>("/api/auth/me", {
        timeoutMs: AUTH_RESTORE_TIMEOUT_MS,
        skipAuthRedirect: true
      });
      if (gen !== restoreGen.current) return;
      const planned = planAuthRestore({ token: t, result: { ok: true, user: data.user } });
      writeCachedAuthUser(planned.user);
      setMisses(0);
      setUser(planned.user as AuthUser);
      setSessionError(planned.sessionError);
      setLoading(planned.loading);
    } catch (e) {
      if (gen !== restoreGen.current) return;
      const planned = planAuthRestore({
        token: t,
        cachedUser: readCachedAuthUser(),
        result: { ok: false, error: e instanceof ApiError ? e : { status: 0, message: String(e) } }
      });
      if (planned.clearToken) clearAuthSession();
      setMisses((n) => (planned.offline ? n + 1 : 0));
      setToken(planned.token);
      setUser(planned.user as AuthUser | null);
      setSessionError(planned.sessionError);
      setLoading(planned.loading);
    }
  }, []);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  // Out of reach: ask again after a while, or at once when the phone is back online.
  useEffect(() => {
    if (!misses) return;
    const again = () => void refreshMe();
    const id = window.setTimeout(again, retryDelay(misses - 1));
    window.addEventListener("online", again);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("online", again);
    };
  }, [misses, refreshMe]);

  // Back in reach: let the open page load what it missed.
  const wasOffline = useRef(false);
  useEffect(() => {
    if (wasOffline.current && !offline && user) window.dispatchEvent(new Event("loom:changed"));
    wasOffline.current = offline;
  }, [offline, user]);

  const begin = useCallback((data: { token: string; user: AuthUser }) => {
    restoreGen.current += 1;
    localStorage.setItem(AUTH_TOKEN_KEY, data.token);
    writeCachedAuthUser(data.user);
    setToken(data.token);
    setUser(data.user);
    setSessionError(null);
    setMisses(0);
    setLoading(false);
  }, []);

  const login = useCallback(async (email: string, password: string, wantPasscode = false) => {
    const data = await apiJson<{ token: string; user: AuthUser }>("/api/auth/login", {
      method: "POST",
      // "email" carries it too, so sign-in still works on a server not yet updated.
      body: JSON.stringify({ login: email, email, password })
    });
    begin(data);
    setOfferPasscode(!passcodeFor(data.user.id) && (wantPasscode || !declinedPasscode(data.user.id)));
  }, [begin]);

  const loginWithPasscode = useCallback(
    async (saved: SavedPasscode, code: string) => {
      try {
        begin(
          await apiJson<{ token: string; user: AuthUser }>("/api/auth/login/passcode", {
            method: "POST",
            body: JSON.stringify({ device: saved.device, secret: saved.secret, code })
          })
        );
      } catch (e) {
        // Removed on the server (too many tries, new password, switched off).
        if (e instanceof ApiError && e.status === 410) forgetPasscode(saved.userId);
        throw e;
      }
    },
    [begin]
  );
  const closeOffer = useCallback(() => setOfferPasscode(false), []);

  const value = useMemo(
    () => ({ user, token, loading, sessionError, offline, login, loginWithPasscode, offerPasscode, closeOffer, logout, refreshMe, begin }),
    [user, token, loading, sessionError, offline, login, loginWithPasscode, offerPasscode, closeOffer, logout, refreshMe, begin]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
