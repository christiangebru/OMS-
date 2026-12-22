import { verifyToken } from "../utils/jwt.js";
import { prisma } from "../db/prisma.js";
import { hasCapability } from "./permissions.js";
import { applyMoneyRedaction } from "../utils/redactMoney.js";

export async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const [type, token] = header.split(" ");
    if (type !== "Bearer" || !token) {
      return res.status(401).json({ message: "Missing or invalid Authorization header" });
    }
    const decoded = verifyToken(token);
    const user = await prisma.user.findUnique({
      where: { id: decoded.sub },
      select: { id: true, email: true, username: true, name: true, role: true, active: true }
    });
    if (!user || user.active === false) {
      return res.status(401).json({ message: "User not found" });
    }
    const { active: _active, ...rest } = user;
    req.user = rest;
    /** When the password itself was typed for this session (not a passcode), in seconds. */
    req.passwordAt = decoded.pw ? decoded.iat : null;
    if (!hasCapability(rest.role, "money.view")) applyMoneyRedaction(req, res);
    next();
  } catch {
    return res.status(401).json({ message: "Invalid or expired token" });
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
