import { Router } from "express";
import bcrypt from "bcryptjs";
import { body, param, validationResult } from "express-validator";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCapability } from "../middleware/permissions.js";
import { isRecordId } from "../utils/recordId.js";
import { removeAllPasscodes } from "../utils/passcode.js";
import { USERNAME_RULE, cleanUsername, freeUsername, isUsername } from "../utils/username.js";

/**
 * Logins. Owners, admins, managers and front-desk staff ("reception") log in;
 * workers are Staff records, not logins (worker roles stay reserved in code).
 */
const router = Router();
router.use(requireAuth, requireCapability("users.manage"));

export const LOGIN_ROLES = ["owner", "admin", "manager", "reception"];
const SALT_ROUNDS = 12;

function publicUser(u) {
  return {
    _id: u.id,
    email: u.email,
    username: u.username,
    name: u.name,
    role: u.role,
    active: u.active !== false,
    createdAt: u.createdAt
  };
}

async function activeOwnerCount(client = prisma) {
  return client.user.count({ where: { role: "owner", active: true } });
}

/** Only an owner can make, change or switch off an owner login. */
function ownerOnly(req, res) {
  if (req.user.role === "owner") return false;
  res.status(403).json({ message: "Only an owner can manage owner logins." });
  return true;
}

router.get("/", async (_req, res) => {
  const users = await prisma.user.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] });
  res.json(users.map(publicUser));
});

router.post(
  "/",
  body("email").isEmail(),
  body("name").trim().notEmpty(),
  body("role").isIn(LOGIN_ROLES),
  body("password").isLength({ min: 8 }),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    if (req.body.role === "owner" && ownerOnly(req, res)) return;
    const email = String(req.body.email).toLowerCase().trim();
    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) return res.status(409).json({ message: "A login with this email already exists" });
    const wanted = cleanUsername(req.body.username);
    if (wanted && !isUsername(wanted)) return res.status(400).json({ message: USERNAME_RULE });
    if (wanted && (await prisma.user.findUnique({ where: { username: wanted } }))) {
      return res.status(409).json({ message: "That username is taken." });
    }
    const user = await prisma.user.create({
      data: {
        email,
        username: wanted || (await freeUsername(prisma, email)),
        name: req.body.name.trim(),
        role: req.body.role,
        passwordHash: await bcrypt.hash(req.body.password, SALT_ROUNDS)
      }
    });
    res.status(201).json(publicUser(user));
  }
);

router.patch(
  "/:id",
  param("id").custom(isRecordId),
  body("name").optional().trim().notEmpty(),
  body("email").optional().isEmail(),
  body("role").optional().isIn(LOGIN_ROLES),
  body("password").optional().isLength({ min: 8 }),
  body("active").optional().isBoolean(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const user = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!user) return res.status(404).json({ message: "Login not found" });
    if ((user.role === "owner" || req.body.role === "owner") && ownerOnly(req, res)) return;

    const data = {};
    if (req.body.name !== undefined) data.name = req.body.name.trim();
    if (req.body.role !== undefined) data.role = req.body.role;
    if (req.body.active !== undefined) data.active = req.body.active === true || req.body.active === "true";
    const username = cleanUsername(req.body.username);
    if (username && username !== user.username) {
      if (!isUsername(username)) return res.status(400).json({ message: USERNAME_RULE });
      if (await prisma.user.findUnique({ where: { username } })) return res.status(409).json({ message: "That username is taken." });
      data.username = username;
    }
    const email = req.body.email && String(req.body.email).toLowerCase().trim();
    if (email && email !== user.email) {
      if (await prisma.user.findUnique({ where: { email } })) return res.status(409).json({ message: "A login with this email already exists" });
      data.email = email;
    }
    if (req.body.password) data.passwordHash = await bcrypt.hash(req.body.password, SALT_ROUNDS);

    const self = user.id === req.user.id;
    const losesOwner =
      user.role === "owner" &&
      user.active !== false &&
      ((data.role && data.role !== "owner") || data.active === false);
    if (self && losesOwner) {
      return res.status(400).json({ message: "You cannot remove your own owner access." });
    }
    if (losesOwner && (await activeOwnerCount()) <= 1) {
      return res.status(400).json({ message: "At least one active owner login must remain." });
    }

    const updated = await prisma.user.update({ where: { id: user.id }, data });
    if (data.passwordHash || data.active === false) await removeAllPasscodes(user.id);
    res.json(publicUser(updated));
  }
);

router.delete("/:id", param("id").custom(isRecordId), async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ message: "Login not found" });
  const user = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!user) return res.status(404).json({ message: "Login not found" });
  if (user.role === "owner" && ownerOnly(req, res)) return;
  if (user.id === req.user.id) return res.status(400).json({ message: "You cannot delete your own login." });
  if (user.role === "owner" && user.active !== false && (await activeOwnerCount()) <= 1) {
    return res.status(400).json({ message: "At least one active owner login must remain." });
  }
  await prisma.user.delete({ where: { id: user.id } });
  res.status(204).send();
});

export default router;
