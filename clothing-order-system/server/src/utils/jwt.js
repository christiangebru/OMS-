import crypto from "crypto";
import jwt from "jsonwebtoken";

const JWT_SECRET = () => {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error("JWT_SECRET is not set");
  return s;
};

export function signToken(payload, expiresIn = "7d") {
  return jwt.sign(payload, JWT_SECRET(), { expiresIn });
}

/** Changes with the password, so a new password ends every older session. */
export const passwordMark = (user) => crypto.createHash("sha256").update(String(user.passwordHash)).digest("hex").slice(0, 16);

/** The token of one signed-in session. */
export const sessionToken = (user, extra = {}) => signToken({ sub: user.id, role: user.role, pm: passwordMark(user), ...extra });

export function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET());
}
