import { Router } from "express";
import bcrypt from "bcryptjs";
import { body, validationResult } from "express-validator";
import { prisma } from "../db/prisma.js";
import { signToken } from "../utils/jwt.js";
import { requireAuth } from "../middleware/auth.js";
import { USERNAME_RULE, cleanUsername, freeUsername, isUsername } from "../utils/username.js";

const router = Router();

const SALT_ROUNDS = 12;

const publicSelf = (u) => ({ id: u.id, email: u.email, username: u.username, name: u.name, role: u.role });

/**
 * Bootstrap first admin user when database is empty (production: disable or protect via env flag).
 */
router.post(
  "/bootstrap",
  body("email").isEmail(),
  body("password").isLength({ min: 8 }),
  body("name").trim().notEmpty(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    const count = await prisma.user.count();
    if (count > 0) {
      return res.status(403).json({ message: "Bootstrap disabled: users already exist" });
    }
    const { email, password, name } = req.body;
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const user = await prisma.user.create({
      data: {
        email: String(email).toLowerCase().trim(),
        username: await freeUsername(prisma, email),
        passwordHash,
        name,
        role: "owner"
      }
    });
    const token = signToken({ sub: user.id, role: user.role });
    return res.status(201).json({
      token,
      user: publicSelf(user)
    });
  }
);

router.post(
  "/login",
  body("password").notEmpty(),
  async (req, res) => {
    const errors = validationResult(req);
    // "login" is a username or an email; older screens send "email".
    const login = cleanUsername(req.body.login || req.body.email);
    if (!errors.isEmpty() || !login) return res.status(400).json({ message: "Enter your username and password." });
    const { password } = req.body;
    const user = await prisma.user.findUnique({ where: login.includes("@") ? { email: login } : { username: login } });
    if (!user || user.active === false) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    const token = signToken({ sub: user.id, role: user.role });
    return res.json({
      token,
      user: publicSelf(user)
    });
  }
);

/** Change your own username, email or password: the current password is asked for first. */
router.post("/account", requireAuth, body("current").notEmpty(), async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ message: "Type your current password." });
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!(await bcrypt.compare(req.body.current, user.passwordHash))) {
    return res.status(400).json({ message: "Your current password is not right." });
  }
  const data = {};
  const username = cleanUsername(req.body.username);
  if (username && username !== user.username) {
    if (!isUsername(username)) return res.status(400).json({ message: USERNAME_RULE });
    if (await prisma.user.findUnique({ where: { username } })) return res.status(409).json({ message: "That username is taken." });
    data.username = username;
  }
  const email = String(req.body.email || "").trim().toLowerCase();
  if (email && email !== user.email) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ message: "That email is not right." });
    if (await prisma.user.findUnique({ where: { email } })) return res.status(409).json({ message: "A login with this email already exists" });
    data.email = email;
  }
  if (req.body.next) {
    if (String(req.body.next).length < 8) return res.status(400).json({ message: "The new password needs at least 8 characters." });
    data.passwordHash = await bcrypt.hash(req.body.next, SALT_ROUNDS);
  }
  if (!Object.keys(data).length) return res.status(400).json({ message: "Nothing to change" });
  const updated = await prisma.user.update({ where: { id: user.id }, data });
  res.json({ user: publicSelf(updated) });
});

router.get("/me", requireAuth, async (req, res) => {
  res.json({ user: publicSelf(req.user) });
});

export default router;
