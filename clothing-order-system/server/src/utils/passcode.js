/*
 * Device passcodes: a 4-digit code that works only on the device it was made on.
 * The device keeps a long random secret; the code is checked only together with
 * it, and five wrong codes in a row remove the passcode for good.
 */
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "../db/prisma.js";
import { isRecordId } from "./recordId.js";

export const MAX_FAILS = 5;
/** Just signed in with the password: no need to ask for it again. */
export const FRESH_SECONDS = 10 * 60;

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const isCode = (code) => typeof code === "string" && /^\d{4}$/.test(code);

/** 0000, 1234, 9876: the first ones anybody tries. */
export function isObvious(code) {
  const steps = [1, 2, 3].map((i) => Number(code[i]) - Number(code[i - 1]));
  return steps.every((s) => s === steps[0]) && Math.abs(steps[0]) <= 1;
}

export async function createPasscode(userId, code) {
  const secret = crypto.randomBytes(32).toString("hex");
  const row = await prisma.devicePasscode.create({
    data: { userId, secretHash: sha(secret), codeHash: await bcrypt.hash(code, 10) }
  });
  return { device: row.id, secret };
}

async function find(device, secret) {
  if (typeof device !== "string" || typeof secret !== "string" || !isRecordId(device)) return null;
  const row = await prisma.devicePasscode.findUnique({ where: { id: device }, include: { user: true } });
  return row && same(row.secretHash, sha(secret)) ? row : null;
}

export async function removePasscode(device, secret) {
  const row = await find(device, secret);
  if (row) await prisma.devicePasscode.deleteMany({ where: { id: row.id } });
}

/** After a password change, or when a login is switched off, every device asks for the password again. */
export const removeAllPasscodes = (userId) => prisma.devicePasscode.deleteMany({ where: { userId } });

/** → { user } | { gone: true } | { left: n } */
export async function checkPasscode(device, secret, code) {
  const row = await find(device, secret);
  if (!row || row.user.active === false) return { gone: true };
  // Counted before the code is checked, so many tries at once cannot slip past the limit.
  const counted = await prisma.devicePasscode.updateMany({
    where: { id: row.id, fails: { lt: MAX_FAILS } },
    data: { fails: { increment: 1 } }
  });
  if (!counted.count) {
    await prisma.devicePasscode.deleteMany({ where: { id: row.id } });
    return { gone: true };
  }
  if (await bcrypt.compare(code, row.codeHash)) {
    await prisma.devicePasscode.updateMany({ where: { id: row.id }, data: { fails: 0, lastUsedAt: new Date() } });
    return { user: row.user };
  }
  const now = await prisma.devicePasscode.findUnique({ where: { id: row.id }, select: { fails: true } });
  const left = now ? MAX_FAILS - now.fails : 0;
  if (left > 0) return { left };
  await prisma.devicePasscode.deleteMany({ where: { id: row.id } });
  return { gone: true };
}
