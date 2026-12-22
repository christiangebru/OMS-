import type { AuthUser } from "./types";

/**
 * People who sign in with a 4-digit code on this device. The secret is what makes
 * the code work here and nowhere else; the code itself is never stored.
 */
export type SavedPasscode = { device: string; secret: string; userId: string; name: string; role: string };

const KEY = "loomPasscodes";
const DECLINED = "loomNoPasscode";

function read<T>(key: string, fallback: T): T {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    return Array.isArray(value) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // private mode or full
  }
}

export const savedPasscodes = () => read<SavedPasscode[]>(KEY, []).filter((p) => p?.device && p.secret && p.userId);
export const passcodeFor = (userId?: string) => savedPasscodes().find((p) => p.userId === userId);

export function rememberPasscode(user: AuthUser, made: { device: string; secret: string }) {
  const entry = { ...made, userId: user.id, name: user.name, role: user.role };
  return write(KEY, [entry, ...savedPasscodes().filter((p) => p.userId !== user.id)]);
}

export const forgetPasscode = (userId: string) => write(KEY, savedPasscodes().filter((p) => p.userId !== userId));

/** "Not now" is remembered, so the offer is made once per person and device. */
export const declinedPasscode = (userId: string) => read<string[]>(DECLINED, []).includes(userId);
export const declinePasscode = (userId: string) => write(DECLINED, [...new Set([...read<string[]>(DECLINED, []), userId])]);
