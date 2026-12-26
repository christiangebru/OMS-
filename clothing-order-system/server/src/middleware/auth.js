import { passwordMark, verifyToken } from "../utils/jwt.js";
import { prisma } from "../db/prisma.js";
import { hasCapability } from "./permissions.js";
import { applyMoneyRedaction } from "../utils/redactMoney.js";

export async function requireAuth(req, res, next) {
  const [type, token] = (req.headers.authorization || "").split(" ");
  if (type !== "Bearer" || !token) {
    return res.status(401).json({ message: "Missing or invalid Authorization header" });
  }
  let decoded;
  try {
    decoded = verifyToken(token);
  } catch {
    return res.status(401).json({ message: "Invalid or expired token" });
  }
  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.sub },
      select: { id: true, email: true, username: true, name: true, role: true, active: true, passwordHash: true }
    });
    if (!user || user.active === false) {
      return res.status(401).json({ message: "User not found" });
    }
    // Sessions from before this check carry no mark; they run out within 7 days.
    if (decoded.pm && decoded.pm !== passwordMark(user)) {
      return res.status(401).json({ message: "Your password was changed. Sign in again." });
    }
    const { active: _active, passwordHash: _hash, ...rest } = user;
    req.user = rest;
    /** When the password itself was typed for this session (not a passcode), in seconds. */
    req.passwordAt = decoded.pw ? decoded.iat : null;
    if (!hasCapability(rest.role, "money.view")) applyMoneyRedaction(req, res);
    next();
  } catch (err) {
    // The database is asleep or busy. A 401 here would sign the person out.
    console.error("[auth] could not load the user", err);
    return res.status(503).json({ message: "The server is not ready yet. Try again in a moment." });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ message: "Unauthorized" });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: "Forbidden" });
    }
    next();
  };
}
