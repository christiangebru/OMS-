import { Router } from "express";
import bcrypt from "bcryptjs";
import { body, validationResult } from "express-validator";
import { prisma } from "../db/prisma.js";
import { sessionToken } from "../utils/jwt.js";
import { mayTryPassword, passwordWasRight } from "../utils/loginLimit.js";
import { requireAuth } from "../middleware/auth.js";
import { FRESH_SECONDS, checkPasscode, createPasscode, isCode, isObvious, removeAllPasscodes, removePasscode } from "../utils/passcode.js";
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
    const token = sessionToken(user);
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
    const password = String(req.body.password);
    if (!mayTryPassword(req, res, login)) return;
    const user = await prisma.user.findUnique({ where: login.includes("@") ? { email: login } : { username: login } });
    if (!user || user.active === false) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    passwordWasRight(req, login);
    const token = sessionToken(user, { pw: true });
    return res.json({
      token,
      user: publicSelf(user)
    });
  }
);

/** Sign in with the 4-digit code of this device. 410 = this device must use the password again. */
router.post("/login/passcode", async (req, res) => {
  const { device, secret, code } = req.body || {};
  if (!isCode(code)) return res.status(400).json({ message: "Enter the 4 digits." });
  const result = await checkPasscode(device, secret, code);
  if (result.gone) return res.status(410).json({ message: "This passcode no longer works. Sign in with your password." });
  if (!result.user) {
    return res.status(401).json({ message: `Wrong passcode. ${result.left} ${result.left === 1 ? "try" : "tries"} left.` });
  }
  const { user } = result;
  res.json({ token: sessionToken(user), user: publicSelf(user) });
});

/** Make a passcode for this device. The password is asked for unless it was typed minutes ago. */
router.post("/passcode", requireAuth, async (req, res) => {
  const { code, password } = req.body || {};
  if (!isCode(code)) return res.status(400).json({ message: "Enter the 4 digits." });
  if (isObvious(code)) return res.status(400).json({ message: "That code is too easy to guess. Choose another." });
  const fresh = req.passwordAt && Date.now() / 1000 - req.passwordAt < FRESH_SECONDS;
  if (!fresh) {
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (password && !mayTryPassword(req, res, user.id)) return;
    if (!password || !(await bcrypt.compare(String(password), user.passwordHash))) {
      return res.status(400).json({ message: password ? "Your current password is not right." : "Type your password to confirm.", code: "need_password" });
    }
    passwordWasRight(req, user.id);
  }
  res.status(201).json(await createPasscode(req.user.id, code));
});

/** Forget a passcode. Holding the device's secret is enough, so it also works signed out. */
router.post("/passcode/remove", async (req, res) => {
  await removePasscode(req.body?.device, req.body?.secret);
  res.status(204).send();
});

/** Change your own username, email or password: the current password is asked for first. */
router.post("/account", requireAuth, body("current").notEmpty(), async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ message: "Type your current password." });
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!mayTryPassword(req, res, user.id)) return;
  if (!(await bcrypt.compare(String(req.body.current), user.passwordHash))) {
    return res.status(400).json({ message: "Your current password is not right." });
  }
  passwordWasRight(req, user.id);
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
  if (data.passwordHash) await removeAllPasscodes(user.id);
  // A new password ends every session; this one goes on with a new token.
  res.json({ user: publicSelf(updated), ...(data.passwordHash ? { token: sessionToken(updated, { pw: true }) } : {}) });
});

router.get("/me", requireAuth, async (req, res) => {
  res.json({ user: publicSelf(req.user) });
});

export default router;
