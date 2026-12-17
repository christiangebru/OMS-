import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth } from "./helpers.js";
import { seedClothingTypes, seedOrderWithItem, createStaff } from "./fixtures.js";
import { prisma } from "../src/db/prisma.js";
import { priceWork, recordPayForCheckpoint, widthBand, priceInRange } from "../src/utils/payroll.js";

async function scan(app, token, barcode, stage, staffId, extra = {}) {
  const res = await request(app)
    .post("/api/production/scan")
    .set(auth(token))
    .send({ barcodeValue: barcode, stage, staffId, ...extra });
  if (res.status !== 200) throw new Error(`${stage}: ${res.status} ${res.body.message}`);
  return res;
}

/** In then out: the worker did the step. */
async function doStep(app, token, barcode, stage, staffId, extra) {
  await scan(app, token, barcode, stage, staffId, extra);
  return scan(app, token, barcode, stage, staffId);
}

const RATES = [
  { kind: "embroidery", embroideryType: "neck_wrists", widthBand: "40-49", minPrice: 800, maxPrice: 1000 },
  { kind: "design", clothingType: "womens_dress", sizeGroup: "adult", minPrice: 200 },
  { kind: "sewing", clothingType: "womens_dress", sizeGroup: "adult", payLevel: "B", minPrice: 500 },
  { kind: "sewing", clothingType: "womens_dress", sizeGroup: "kids", payLevel: "B", minPrice: 300 },
  { kind: "offsite", clothingType: "shirt", sizeGroup: "adult", work: "SEWING_CUTTING", minPrice: 300 }
];

const linesOf = (staffId) => prisma.payLine.findMany({ where: { staffId }, orderBy: { at: "asc" } });
const amounts = (lines) => lines.map((l) => [l.type, l.work, Number(l.amount)]);

describe("payroll from the scans", () => {
  let app;
  let manager;
  let owner;

  beforeAll(async () => {
    await connectTestDb();
    app = createTestApp();
  });
  afterAll(disconnectTestDb);

  beforeEach(async () => {
    await clearDb();
    await seedClothingTypes();
    manager = await createUser({ email: "m@test.local", name: "Manager", role: "manager" });
    owner = await createUser({ email: "o@test.local", name: "Owner", role: "owner" });
    const res = await request(app)
      .post("/api/payroll/price-lists")
      .set(auth(owner.token))
      .send({ startsOn: "2026-01-01", rates: RATES });
    expect(res.status).toBe(201);
  });

  async function dressWithWorkers() {
    const seeded = await seedOrderWithItem({ clothingType: "womens_dress" });
    await prisma.orderItem.update({
      where: { id: seeded.item.id },
      data: { embroideryType: "neck_wrists", embroideryWidthCm: 45, embroideryDensity: "normal" }
    });
    const designer = await createStaff({ name: "Designer", stages: ["DESIGN"] });
    const embroiderer = await createStaff({ name: "Embroiderer", stages: ["EMBROIDERY"] });
    const sewer = await createStaff({ name: "Sewer", stages: ["SEWING_CUTTING", "FINAL_SEWING"] });
    await prisma.staff.update({ where: { id: sewer._id }, data: { payLevel: "B" } });
    return { ...seeded, designer, embroiderer, sewer };
  }

  it("pays design, embroidery and one sewing price to whoever scanned each step out", async () => {
    const { item, designer, embroiderer, sewer, staff } = await dressWithWorkers();
    const bc = item.barcodeValue;
    await doStep(app, manager.token, bc, "SEWING_CUTTING", sewer._id);
    expect(await linesOf(sewer._id)).toHaveLength(0); // sewing & cutting alone is never paid
    await doStep(app, manager.token, bc, "DESIGN", designer._id);
    await doStep(app, manager.token, bc, "EMBROIDERY", embroiderer._id);
    await doStep(app, manager.token, bc, "FINAL_SEWING", sewer._id);
    await doStep(app, manager.token, bc, "FINISHING", staff._id);

    expect(amounts(await linesOf(designer._id))).toEqual([["design_fee_in", "design", 200]]);
    expect(amounts(await linesOf(embroiderer._id))).toEqual([
      ["earning", "embroidery", 900],
      ["design_fee_out", "design", -200]
    ]);
    const sewing = await linesOf(sewer._id);
    expect(amounts(sewing)).toEqual([["earning", "sewing", 500]]);
    expect(sewing[0].needsReview).toBe(false);
    expect(await linesOf(staff._id)).toHaveLength(0); // finishing is salaried, not per piece
  });

  it("flags sewing when someone else did the cutting, and pays the full price to the final sewer", async () => {
    const { item, sewer, staff } = await dressWithWorkers();
    await doStep(app, manager.token, item.barcodeValue, "SEWING_CUTTING", staff._id);
    await doStep(app, manager.token, item.barcodeValue, "DESIGN", staff._id, { adminOverride: true });
    await doStep(app, manager.token, item.barcodeValue, "EMBROIDERY", staff._id);
    await doStep(app, manager.token, item.barcodeValue, "FINAL_SEWING", sewer._id);
    const [line] = await linesOf(sewer._id);
    expect(Number(line.amount)).toBe(500);
    expect(line.needsReview).toBe(true);
    expect(line.note).toMatch(/another worker/);
  });

  it("pays a redone step once and marks the redo", async () => {
    const { item, embroiderer } = await dressWithWorkers();
    const now = new Date();
    const first = await prisma.stageCheckpoint.create({
      data: { orderItemId: item.id, stage: "EMBROIDERY", checkedInAt: now, checkedOutAt: now, checkedInByStaffId: embroiderer._id }
    });
    const again = await prisma.stageCheckpoint.create({
      data: { orderItemId: item.id, stage: "EMBROIDERY", checkedInAt: now, checkedOutAt: now, checkedInByStaffId: embroiderer._id }
    });
    await prisma.$transaction((tx) => recordPayForCheckpoint(tx, first.id));
    await prisma.$transaction((tx) => recordPayForCheckpoint(tx, first.id)); // same scan twice: nothing new
    await prisma.$transaction((tx) => recordPayForCheckpoint(tx, again.id));
    expect(amounts(await linesOf(embroiderer._id))).toEqual([
      ["earning", "embroidery", 900],
      ["redone", "embroidery", 0]
    ]);
  });

  it("parts: one price for the finished garment, paid with the last part to who finished it", async () => {
    const { item, embroiderer, designer } = await dressWithWorkers();
    const other = await createStaff({ name: "Rush helper", stages: ["EMBROIDERY"] });
    const now = new Date();
    const parts = [];
    for (const [i, code] of ["WR", "UB", "LB"].entries()) {
      parts.push(
        await prisma.orderItem.create({
          data: {
            order: item.order, orderId: item.orderId, clothingCode: `C1-${code}`, clothingType: item.clothingType,
            fabricType: "cotton", color: "white", quantity: 1, neckType: "oval", handType: "normal", size: "adult",
            barcodeValue: `${item.barcodeValue}-${code}-${i}`, barcodeGeneratedAt: now, itemKind: "part",
            parentItemId: item.id, partCode: code, itemIndex: 1, skipStages: ["SEWING_CUTTING"]
          }
        })
      );
    }
    const done = (orderItemId, stage, staffId) =>
      prisma.stageCheckpoint.create({ data: { orderItemId, stage, checkedInAt: now, checkedOutAt: now, checkedInByStaffId: staffId } });
    for (const [i, p] of parts.entries()) {
      const cp = await done(p.id, "EMBROIDERY", i < 2 ? embroiderer._id : other._id);
      await prisma.$transaction((tx) => recordPayForCheckpoint(tx, cp.id));
      // Nothing is paid for a part on its own.
      if (i < parts.length - 1) expect(await prisma.payLine.count()).toBe(0);
    }
    const design = await done(item.id, "DESIGN", designer._id);
    await prisma.$transaction((tx) => recordPayForCheckpoint(tx, design.id));

    expect(await linesOf(embroiderer._id)).toHaveLength(0);
    const finished = await linesOf(other._id);
    expect(amounts(finished)).toEqual([
      ["earning", "embroidery", 900],
      ["design_fee_out", "design", -200]
    ]);
    expect(finished[0].needsReview).toBe(true);
    expect(finished[0].note).toMatch(/Embroiderer also worked on it/);
    expect(amounts(await linesOf(designer._id))).toEqual([["design_fee_in", "design", 200]]);

    // A part done again later is a redo, not a second payment.
    const again = await done(parts[0].id, "EMBROIDERY", embroiderer._id);
    await prisma.$transaction((tx) => recordPayForCheckpoint(tx, again.id));
    expect(amounts(await linesOf(embroiderer._id))).toEqual([["redone", "embroidery", 0]]);
  });

  it("pays a registered off-site maker when the trip comes back; a typed name only is not paid", async () => {
    const maker = await request(app).post("/api/off-site/makers").set(auth(manager.token)).send({ name: "Kebede" });
    expect(maker.status).toBe(201);
    const { item, staff } = await seedOrderWithItem({ clothingType: "shirt" });
    await scan(app, manager.token, item.barcodeValue, "OFF_SITE", staff._id, { offSiteMakerId: maker.body._id });
    await scan(app, manager.token, item.barcodeValue, "OFF_SITE", staff._id);
    const lines = await prisma.payLine.findMany({ where: { offSiteMakerId: maker.body._id } });
    expect(amounts(lines)).toEqual([["earning", "offsite", 300]]);

    const other = await seedOrderWithItem({ clothingType: "shirt" });
    await scan(app, manager.token, other.item.barcodeValue, "OFF_SITE", other.staff._id, { offSiteHandlerName: "Someone" });
    await scan(app, manager.token, other.item.barcodeValue, "OFF_SITE", other.staff._id);
    expect(await prisma.payLine.count()).toBe(1);
  });

  it("parts sent out one by one: the maker and the shop are each paid once, when the garment is done", async () => {
    const { item, embroiderer } = await dressWithWorkers();
    const maker = await request(app).post("/api/off-site/makers").set(auth(manager.token)).send({ name: "Stitcher" });
    const now = new Date();
    const part = (code, i) =>
      prisma.orderItem.create({
        data: {
          order: item.order, orderId: item.orderId, clothingCode: `C1-${code}`, clothingType: item.clothingType,
          fabricType: "cotton", color: "white", quantity: 1, neckType: "oval", handType: "normal", size: "adult",
          barcodeValue: `${item.barcodeValue}-${code}-${i}`, barcodeGeneratedAt: now, itemKind: "part",
          parentItemId: item.id, partCode: code, itemIndex: 1, skipStages: ["SEWING_CUTTING"]
        }
      });
    const [wrist, body] = [await part("WR", 0), await part("UB", 1)];
    const trip = (orderItemId) =>
      prisma.stageCheckpoint.create({
        data: {
          orderItemId, stage: "OFF_SITE", checkedInAt: now, checkedOutAt: now,
          coveredStages: ["EMBROIDERY"], offSiteMakerId: maker.body._id
        }
      });
    const pay = (cp) => prisma.$transaction((tx) => recordPayForCheckpoint(tx, cp.id));

    // The wrist is done in the shop, the body by the maker.
    const shop = await prisma.stageCheckpoint.create({
      data: { orderItemId: wrist.id, stage: "EMBROIDERY", checkedInAt: now, checkedOutAt: now, checkedInByStaffId: embroiderer._id }
    });
    await pay(shop);
    expect(await prisma.payLine.count()).toBe(0);
    await pay(await trip(body.id));

    const mine = (await linesOf(embroiderer._id)).filter((l) => l.work === "embroidery");
    expect(mine.map((l) => Number(l.amount))).toEqual([900]);
    expect(mine[0].note).toMatch(/off-site/);
    expect(await prisma.payLine.count({ where: { offSiteMakerId: maker.body._id } })).toBe(1);
  });

  it("a netela ordered with a dress is included in its price; ordered alone it is paid", async () => {
    const { item, embroiderer } = await dressWithWorkers();
    const now = new Date();
    const specs = { embroideryType: "neck_wrists", embroideryWidthCm: 45, embroideryDensity: "normal" };
    const netela = await prisma.orderItem.create({
      data: {
        order: item.order, orderId: item.orderId, clothingCode: "N1", clothingType: "netela", fabricType: "cotton",
        color: "white", quantity: 1, neckType: "oval", handType: "normal", size: "adult", itemKind: "accessory",
        barcodeValue: `${item.barcodeValue}-N`, barcodeGeneratedAt: now, itemIndex: 2, ...specs
      }
    });
    const scanned = async (orderItemId) => {
      const cp = await prisma.stageCheckpoint.create({
        data: { orderItemId, stage: "EMBROIDERY", checkedInAt: now, checkedOutAt: now, checkedInByStaffId: embroiderer._id }
      });
      await prisma.$transaction((tx) => recordPayForCheckpoint(tx, cp.id));
    };
    await scanned(netela.id);
    expect(await linesOf(embroiderer._id)).toHaveLength(0);
    await scanned(item.id);
    expect((await linesOf(embroiderer._id)).map((l) => Number(l.amount))).toEqual([900]);

    const alone = await seedOrderWithItem({ clothingType: "netela" });
    await prisma.orderItem.update({ where: { id: alone.item.id }, data: { itemKind: "accessory", ...specs } });
    await scanned(alone.item.id);
    expect((await linesOf(embroiderer._id)).map((l) => Number(l.amount))).toEqual([900, 900]);
  });

  it("writes a 0 line for the owner when a price is missing", async () => {
    const { item, embroiderer, staff } = await dressWithWorkers();
    await prisma.orderItem.update({ where: { id: item.id }, data: { embroideryWidthCm: 75 } });
    await doStep(app, manager.token, item.barcodeValue, "SEWING_CUTTING", staff._id);
    await doStep(app, manager.token, item.barcodeValue, "EMBROIDERY", embroiderer._id, { adminOverride: true });
    const [line] = (await linesOf(embroiderer._id)).filter((l) => l.work === "embroidery");
    expect(Number(line.amount)).toBe(0);
    expect(line.needsReview).toBe(true);
    expect(line.note).toMatch(/No embroidery price/);
  });

  it("owner: pay log, payments, payday; lines can never be changed; used lists are locked", async () => {
    const { item, order, embroiderer, staff } = await dressWithWorkers();
    await doStep(app, manager.token, item.barcodeValue, "SEWING_CUTTING", staff._id);
    await doStep(app, manager.token, item.barcodeValue, "EMBROIDERY", embroiderer._id, { adminOverride: true });

    const pay = await request(app)
      .post(`/api/payroll/staff/${embroiderer._id}/lines`)
      .set(auth(owner.token))
      .send({ type: "payment", amount: 600, method: "cash" });
    expect(pay.status).toBe(201);
    expect(pay.body.balance).toBe(300);
    const noReason = await request(app)
      .post(`/api/payroll/staff/${embroiderer._id}/lines`)
      .set(auth(owner.token))
      .send({ type: "correction", amount: -50 });
    expect(noReason.status).toBe(400);

    const summary = await request(app).get("/api/payroll/summary").set(auth(owner.token));
    expect(summary.body.rows.find((r) => r._id === embroiderer._id).balance).toBe(300);
    await request(app).post("/api/payroll/payday").set(auth(owner.token)).send({ scope: "staff" });
    const after = await request(app).get("/api/payroll/summary").set(auth(owner.token));
    const row = after.body.rows.find((r) => r._id === embroiderer._id);
    expect(row).toMatchObject({ balance: 300, carriedOver: 300, earned: 0 });

    // Nobody but the owner.
    const admin = await createUser({ email: "a@test.local", name: "Admin", role: "admin" });
    expect((await request(app).get("/api/payroll/summary").set(auth(admin.token))).status).toBe(403);
    expect((await request(app).get("/api/payroll/summary").set(auth(manager.token))).status).toBe(403);

    // Append-only.
    await expect(prisma.payLine.updateMany({ data: { amount: 1 } })).rejects.toThrow(/append-only/);
    await expect(prisma.payLine.deleteMany({})).rejects.toThrow(/append-only/);

    // The list that paid someone cannot be edited; the paid order cannot be deleted.
    const lists = await request(app).get("/api/payroll/price-lists").set(auth(owner.token));
    const put = await request(app)
      .put(`/api/payroll/price-lists/${lists.body.lists[0]._id}`)
      .set(auth(owner.token))
      .send({ rates: [] });
    expect(put.status).toBe(409);
    const del = await request(app).delete(`/api/orders/${order.orderId}`).set(auth(owner.token));
    expect(del.status).toBe(409);
  });

  it("a missing price or pay level never locks the list, and fills in by itself once it is set", async () => {
    const { item, designer, embroiderer, sewer, staff } = await dressWithWorkers();
    await prisma.staff.update({ where: { id: sewer._id }, data: { payLevel: "" } });
    const lists = await request(app).get("/api/payroll/price-lists").set(auth(owner.token));
    const listId = lists.body.lists[0]._id;
    // Take the design fee out of the list so that line waits too.
    const noFee = RATES.filter((r) => r.kind !== "design");
    expect((await request(app).put(`/api/payroll/price-lists/${listId}`).set(auth(owner.token)).send({ rates: noFee })).status).toBe(200);

    const bc = item.barcodeValue;
    await doStep(app, manager.token, bc, "SEWING_CUTTING", sewer._id);
    await doStep(app, manager.token, bc, "DESIGN", designer._id);
    await doStep(app, manager.token, bc, "EMBROIDERY", embroiderer._id);
    await doStep(app, manager.token, bc, "FINAL_SEWING", sewer._id);
    expect(await linesOf(sewer._id)).toHaveLength(1);
    expect(Number((await linesOf(sewer._id))[0].amount)).toBe(0);

    const summary = await request(app).get("/api/payroll/summary").set(auth(owner.token));
    expect(summary.body.waiting.count).toBe(2);
    expect(summary.body.rows.find((r) => r._id === sewer._id).waiting).toBe(1);

    // The embroidery line already paid at this list's prices, so those stay put; blanks can still be filled.
    const changedPrice = RATES.map((r) => (r.kind === "embroidery" ? { ...r, minPrice: 1 } : r));
    expect((await request(app).put(`/api/payroll/price-lists/${listId}`).set(auth(owner.token)).send({ rates: changedPrice })).status).toBe(409);
    const withFee = await request(app).put(`/api/payroll/price-lists/${listId}`).set(auth(owner.token)).send({ rates: RATES });
    expect(withFee.status).toBe(200);
    expect(withFee.body.caughtUp.fixed).toBe(1);
    expect(amounts(await linesOf(designer._id))).toEqual([["design_fee_in", "design", 0], ["price_added", "design", 200]]);
    expect((await linesOf(embroiderer._id)).map((l) => Number(l.amount))).toEqual([900, -200]);

    // The pay level was what the sewing line was waiting for.
    const lvl = await request(app).patch(`/api/payroll/staff/${sewer._id}/settings`).set(auth(owner.token)).send({ payLevel: "B" });
    expect(lvl.body.caughtUp.fixed).toBe(1);
    expect(lvl.body.balance).toBe(500);
    expect(lvl.body.waiting).toBe(0);
    // Setting it again changes nothing: a line is fixed once.
    const again = await request(app).patch(`/api/payroll/staff/${sewer._id}/settings`).set(auth(owner.token)).send({ payLevel: "B" });
    expect(again.body.caughtUp.fixed).toBe(0);
    expect(await linesOf(staff._id)).toHaveLength(0);
  });

  it("pay run: pays several people at once, adds a salary, closes the week, and cannot be recorded twice", async () => {
    const { item, embroiderer, staff } = await dressWithWorkers();
    await doStep(app, manager.token, item.barcodeValue, "SEWING_CUTTING", staff._id);
    await doStep(app, manager.token, item.barcodeValue, "DESIGN", staff._id);
    await doStep(app, manager.token, item.barcodeValue, "EMBROIDERY", embroiderer._id);
    const finisher = await createStaff({ name: "Finisher", stages: ["FINISHING"] });
    await prisma.staff.update({ where: { id: finisher._id }, data: { payType: "salary", monthlySalary: 6000 } });
    const month = new Date().toISOString().slice(0, 7);
    const body = {
      scope: "staff",
      method: "bank",
      runKey: "run-key-0001",
      items: [
        { id: embroiderer._id, amount: 900 },
        { id: finisher._id, amount: 6000, salaryMonth: month }
      ]
    };
    const res = await request(app).post("/api/payroll/payday").set(auth(owner.token)).send(body);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ paid: 2, total: 6900 });
    expect(amounts(await linesOf(finisher._id))).toEqual([["salary", "", 6000], ["payment", "", -6000]]);
    expect((await prisma.payLine.findFirst({ where: { staffId: embroiderer._id, type: "payment" } })).method).toBe("bank");
    const twice = await request(app).post("/api/payroll/payday").set(auth(owner.token)).send(body);
    expect(twice.status).toBe(409);
    expect(await prisma.payLine.count({ where: { type: "payment" } })).toBe(2);
    const after = await request(app).get("/api/payroll/summary").set(auth(owner.token));
    const row = after.body.rows.find((r) => r._id === finisher._id);
    expect(row).toMatchObject({ balance: 0, salaryAdded: true });
    expect(after.body.lastPayday).toBeTruthy();
  });

  it("prices: width bands, density point, kids sewing differs", () => {
    expect(widthBand(29)).toBe("0-29");
    expect(widthBand(45)).toBe("40-49");
    expect(widthBand(80)).toBe("70+");
    expect([priceInRange(800, 1000, "light"), priceInRange(800, 1000, "normal"), priceInRange(800, 1000, "heavy")]).toEqual([800, 900, 1000]);
    const list = { id: "x", rates: RATES };
    const adult = priceWork({ kind: "sewing", list, garment: { size: "adult", quantity: 1 }, typeKey: "womens_dress", payLevel: "B" });
    const kids = priceWork({ kind: "sewing", list, garment: { size: "kids", audience: "kids_girl", quantity: 2 }, typeKey: "womens_dress", payLevel: "B" });
    expect([adult.amount, kids.amount]).toEqual([500, 600]);
  });

  it("order API keeps the pay specs per garment", async () => {
    const res = await request(app)
      .post("/api/orders")
      .set(auth(owner.token))
      .send({
        requiredCompletionDate: new Date(Date.now() + 7 * 864e5).toISOString(),
        customerName: "Specs Customer",
        customerPhone: "0911223344",
        items: [
          {
            clothingCode: "D1",
            clothingType: "Dress · Emb",
            fabricType: "cotton",
            color: "white",
            neckType: "oval",
            handType: "normal",
            size: "adult",
            embroideryType: "full",
            embroideryWidthCm: 52,
            embroideryLengthCm: 120,
            embroideryDensity: "heavy"
          }
        ]
      });
    expect(res.status).toBe(201);
    const stored = await prisma.orderItem.findFirst({ where: { clothingCode: "D1" } });
    expect(stored).toMatchObject({ embroideryType: "full", embroideryWidthCm: 52, embroideryLengthCm: 120, embroideryDensity: "heavy" });
    const bad = await request(app)
      .post("/api/orders")
      .set(auth(owner.token))
      .send({
        requiredCompletionDate: new Date().toISOString(),
        customerName: "X",
        customerPhone: "0911000000",
        items: [{ clothingCode: "D2", clothingType: "Dress · Emb", fabricType: "c", color: "w", neckType: "oval", handType: "normal", size: "adult", embroideryDensity: "thick" }]
      });
    expect(bad.status).toBe(400);
  });
});
