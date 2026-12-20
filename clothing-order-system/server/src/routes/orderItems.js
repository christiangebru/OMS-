import { syncParts } from "../utils/orderItemsWrite.js";
import { resizedCut } from "../utils/cutSize.js";
import { Router } from "express";
import { param, body, validationResult } from "express-validator";
import { prisma } from "../db/prisma.js";
import { s, sMany } from "../utils/serialize.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCapability } from "../middleware/permissions.js";
import { ItemAudience, SizeCategory } from "../constants/production.js";
import { uploadItemImages } from "../middleware/upload.js";
import { buildSingleLabelPdf } from "../utils/labelPdf.js";
import { buildScanDetails } from "../utils/scanDetails.js";
import { resolveStageSequence } from "../utils/stageSequence.js";
import { buildStageStates } from "../utils/stageTimeline.js";
import { itemOffSiteStages } from "../utils/offSite.js";
import { doneByNames } from "../utils/workerPlan.js";
import { persistPublicImage } from "../utils/objectStore.js";
import { isRecordId } from "../utils/recordId.js";

const router = Router();
router.use(requireAuth);

router.get("/:id/scan-details", param("id").custom(isRecordId), async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const details = await buildScanDetails(req.params.id);
  if (!details) return res.status(404).json({ message: "Order item not found" });
  res.json(details);
});

router.get("/:id/timeline", param("id").custom(isRecordId), async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const item = await prisma.orderItem.findUnique({ where: { id: req.params.id } });
  if (!item) return res.status(404).json({ message: "Order item not found" });

  const checkpoints = await prisma.stageCheckpoint.findMany({
    where: { orderItemId: item.id },
    orderBy: { checkedInAt: "asc" }
  });

  const staffIds = [
    ...new Set(
      checkpoints
        .flatMap((c) => [c.checkedInByStaffId, c.checkedOutByStaffId])
        .filter(Boolean)
    )
  ];
  const staffDocs = staffIds.length
    ? await prisma.staff.findMany({ where: { id: { in: staffIds } } })
    : [];
  const staffMap = new Map(staffDocs.map((st) => [st.id, st]));

  const { stageSequence, offSiteStages: seqOffSite } = await resolveStageSequence(item.clothingType, item.clothingCode, item.skipStages);
  const order = await prisma.order.findUnique({
    where: { id: item.order },
    select: { requiredCompletionDate: true }
  });
  const openAssignment = await prisma.staffAssignment.findFirst({
    where: { orderItemId: item.id, completedAt: null },
    include: { staff: true }
  });

  const timeline = checkpoints.map((c) => {
    const inStaff = c.checkedInByStaffId ? staffMap.get(c.checkedInByStaffId) : null;
    const outStaff = c.checkedOutByStaffId ? staffMap.get(c.checkedOutByStaffId) : null;
    const durationMs =
      c.checkedInAt && c.checkedOutAt
        ? new Date(c.checkedOutAt) - new Date(c.startedAt || c.checkedInAt)
        : c.checkedInAt && !c.checkedOutAt
          ? Date.now() - new Date(c.checkedInAt).getTime()
          : null;

    return {
      _id: c.id,
      stage: c.stage,
      checkedInAt: c.checkedInAt,
      checkedOutAt: c.checkedOutAt,
      notes: c.notes,
      checkedInBy: inStaff ? { _id: inStaff.id, name: inStaff.name, role: inStaff.role } : null,
      checkedOutBy: outStaff
        ? { _id: outStaff.id, name: outStaff.name, role: outStaff.role }
        : null,
      durationMs,
      open: Boolean(c.checkedInAt && !c.checkedOutAt)
    };
  });

  const stages = buildStageStates(checkpoints, stageSequence, {
    dueDate: order?.requiredCompletionDate,
    assignment: openAssignment,
    offSiteStages: itemOffSiteStages(item, seqOffSite),
    doneBy: await doneByNames(item)
  }).map((st) => {
    const entry = timeline.find((t) => t.stage === st.stage);
    return {
      ...st,
      checkedInBy: entry?.checkedInBy || null,
      checkedOutBy: entry?.checkedOutBy || null
    };
  });

  res.json({
    orderItemId: item.id,
    orderId: item.orderId,
    clothingType: item.clothingType,
    stageSequence,
    stages,
    timeline
  });
});

router.post("/:id/images", param("id").custom(isRecordId), (req, res) => {
  uploadItemImages.array("images", 12)(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ message: err.message || "Upload failed" });
    }
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const item = await prisma.orderItem.findUnique({ where: { id: req.params.id } });
    if (!item) return res.status(404).json({ message: "Order item not found" });

    const files = req.files || [];
    if (!files.length) {
      return res.status(400).json({ message: "No files uploaded (field name: images)" });
    }

    const captions = Array.isArray(req.body.captions)
      ? req.body.captions
      : req.body.caption
        ? [req.body.caption]
        : [];
    const categories = Array.isArray(req.body.categories)
      ? req.body.categories
      : req.body.category
        ? [req.body.category]
        : [];

    const existingCount = await prisma.orderItemImage.count({
      where: { orderItemId: item.id }
    });
    const now = new Date();
    const docs = await Promise.all(
      files.map(async (f, i) =>
        prisma.orderItemImage.create({
          data: {
            orderItemId: item.id,
            imageUrl: await persistPublicImage(f),
            caption: captions[i] || "",
            category: categories[i] || "other",
            sortOrder: existingCount + i,
            uploadedAt: now
          }
        })
      )
    );

    res.status(201).json(sMany(docs));
  });
});

router.delete(
  "/:id/images/:imageId",
  param("id").custom(isRecordId),
  param("imageId").custom(isRecordId),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const image = await prisma.orderItemImage.findFirst({
      where: { id: req.params.imageId, orderItemId: req.params.id }
    });
    if (!image) return res.status(404).json({ message: "Image not found" });
    await prisma.orderItemImage.delete({ where: { id: image.id } });
    res.status(204).send();
  }
);

router.patch(
  "/:id/images/:imageId",
  param("id").custom(isRecordId),
  param("imageId").custom(isRecordId),
  body("caption").optional().isString(),
  body("category").optional().isString(),
  body("sortOrder").optional().isInt(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const image = await prisma.orderItemImage.findFirst({
      where: { id: req.params.imageId, orderItemId: req.params.id }
    });
    if (!image) return res.status(404).json({ message: "Image not found" });
    const data = {};
    if (req.body.caption !== undefined) data.caption = String(req.body.caption);
    if (req.body.category !== undefined) data.category = String(req.body.category);
    if (req.body.sortOrder !== undefined) data.sortOrder = Number(req.body.sortOrder);
    const updated = Object.keys(data).length
      ? await prisma.orderItemImage.update({ where: { id: image.id }, data })
      : image;
    res.json(s(updated));
  }
);

/**
 * Ready-made piece (stock order, no customer): the owner or admin can change
 * its sale price and specs by scanning it. Customer garments are changed on
 * the order instead; a piece already sent to the shop belongs to the shop.
 */
const TEXT_FIELDS = ["color", "fabricType", "notes"];
router.patch(
  "/:id/ready-made",
  requireCapability("readymade.edit"),
  param("id").custom(isRecordId),
  body("unitPrice").optional().isFloat({ min: 0 }),
  body("color").optional().isString().trim().notEmpty(),
  body("fabricType").optional().isString().trim().notEmpty(),
  body("notes").optional().isString(),
  body("size").optional().isIn(SizeCategory),
  body("audience").optional().isIn(["", ...ItemAudience]),
  body("length").optional().isIn(["", "full", "short"]),
  body("measurements").optional().isObject(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ message: "Check the values", errors: errors.array() });

    const item = await prisma.orderItem.findUnique({ where: { id: req.params.id } });
    if (!item) return res.status(404).json({ message: "Garment not found" });
    const order = await prisma.order.findUnique({ where: { id: item.order }, select: { forStock: true } });
    if (!order?.forStock) {
      return res.status(400).json({ message: "This is a customer's garment — change it on the order." });
    }
    if (item.handedOverAt) return res.status(400).json({ message: "Already sent to the shop — change it there." });

    const data = {};
    if (req.body.unitPrice !== undefined) data.unitPrice = Number(req.body.unitPrice);
    for (const f of TEXT_FIELDS) if (req.body[f] !== undefined) data[f] = String(req.body[f]).trim();
    for (const f of ["size", "audience", "length"]) if (req.body[f] !== undefined) data[f] = req.body[f];
    if (req.body.measurements) {
      // Only the size fields the piece already has (stored as text, like on new orders); gender stays.
      const current = item.measurements && typeof item.measurements === "object" ? { ...item.measurements } : {};
      for (const [k, v] of Object.entries(req.body.measurements)) {
        if (k === "gender" || !(k in current)) continue;
        current[k] = v == null ? "" : String(v).trim().slice(0, 20);
      }
      data.measurements = current;
    }
    if (data.measurements || data.size) {
      const size = await resizedCut(item, data, prisma);
      if (size !== undefined) data.fabricSize = size;
    }
    if (!Object.keys(data).length) return res.status(400).json({ message: "Nothing to change" });
    const updated = await prisma.orderItem.update({ where: { id: item.id }, data });
    await syncParts(item.id, data, prisma);
    res.json({ ok: true, item: s(updated), message: "Saved. Reprint its label if the price or specs on it changed." });
  }
);

/** "Waiting for shemma": a note the floor can see. It stops nothing. */
router.patch("/:id/waiting", requireCapability("scan"), param("id").custom(isRecordId), body("note").isString(), async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  const item = await prisma.orderItem.findUnique({ where: { id: req.params.id } });
  if (!item) return res.status(404).json({ message: "Garment not found" });
  const waitingFor = String(req.body.note).trim().slice(0, 80);
  await prisma.orderItem.update({ where: { id: item.id }, data: { waitingFor } });
  res.json({ ok: true, waitingFor });
});

router.get("/:id/barcode-label", param("id").custom(isRecordId), async (req, res) => {
  const item = await prisma.orderItem.findUnique({ where: { id: req.params.id } });
  if (!item) return res.status(404).json({ message: "Order item not found" });

  const pdf = await buildSingleLabelPdf({
    barcodeValue: item.barcodeValue,
    title: item.clothingType,
    subtitle: item.orderId
  });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="item-${item.barcodeValue}.pdf"`);
  res.send(pdf);
});

export default router;
