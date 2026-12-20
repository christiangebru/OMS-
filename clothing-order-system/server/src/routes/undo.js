import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { requireCapability } from "../middleware/permissions.js";
import { undo } from "../utils/undo.js";

const router = Router();
router.use(requireAuth);

router.post("/:token", requireCapability("scan"), async (req, res) => {
  try {
    await undo(req.params.token, req.user);
    res.json({ ok: true, message: "Undone" });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ message: e.message });
    throw e;
  }
});

export default router;
