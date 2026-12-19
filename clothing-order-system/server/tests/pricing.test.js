import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth } from "./helpers.js";
import { seedClothingTypes } from "./fixtures.js";
import { prisma } from "../src/db/prisma.js";
import { capRoom, orderDiscount } from "../src/utils/pricing.js";

const dress = (extra = {}) => ({
  clothingCode: "DRESS",
  clothingType: "womens_dress",
  fabricType: "Wool",
  color: "White",
  neckType: "oval",
  handType: "normal",
  size: "adult",
  measurements: { gender: "female", breast: "92", waist: "70", bodiceLength: "40", skirtLength: "105" },
  quantity: 1,
  embroideryType: "neck_wrists",
  embroideryWidthCm: 45,
  embroideryDensity: "normal",
  ...extra
});

describe("discount rules", () => {
  const items = (n, price) => Array.from({ length: n }, () => ({ unitPrice: price, quantity: 1 }));
  const garments = (n, lowest) => Array.from({ length: n }, () => ({ lowest }));
  const run = (o) => orderDiscount({ items: items(1, 6000), garments: garments(1, 1000), deposit: 0, priority: "NORMAL", ...o });

  it("adds up the reasons and rounds to a hundred", () => {
    const d = run({ returning: true, deposit: 3000 });
    expect([d.percent, d.payable, d.amount]).toEqual([8, 5500, 500]);
    expect(run({ returning: true, deposit: 3000, items: items(6, 1000), garments: garments(6, 100) }).percent).toBe(13);
  });
  it("gives none to a new single order or a rush order", () => {
    expect(run({}).amount).toBe(0);
    expect(run({ returning: true, priority: "RUSH" }).amount).toBe(0);
  });
  it("never passes 4,000 or goes under the lowest price", () => {
    const big = run({ returning: true, groupOrder: true, deposit: 40000, items: items(1, 60000), garments: garments(1, 1000) });
    expect(big.amount).toBe(4000);
    expect(run({ returning: true, garments: garments(1, 5900) }).payable).toBe(5900);
  });
  it("keeps the room on the starting prices within the ceiling", () => {
    const [g] = capRoom([{ lowest: 50000, price: 57500 }], [1]);
    expect(g.price).toBe(54000);
  });
});

describe("price estimator", () => {
  let app;
  let owner;
  let reception;
  let manager;

  beforeAll(async () => {
    await connectTestDb();
    app = createTestApp();
  });
  afterAll(disconnectTestDb);

  beforeEach(async () => {
    await clearDb();
    await seedClothingTypes();
    owner = await createUser({ email: "o@test.local", name: "Owner", role: "owner" });
    reception = await createUser({ email: "r@test.local", name: "Desk", role: "reception" });
    manager = await createUser({ email: "m@test.local", name: "Manager", role: "manager" });
    const rates = [
      { kind: "embroidery", embroideryType: "neck_wrists", widthBand: "40-49", minPrice: 800, maxPrice: 1000 },
      { kind: "design", clothingType: "womens_dress", sizeGroup: "adult", minPrice: 200 },
      { kind: "sewing", clothingType: "womens_dress", sizeGroup: "adult", payLevel: "A", minPrice: 600 },
      { kind: "sewing", clothingType: "womens_dress", sizeGroup: "adult", payLevel: "B", minPrice: 500 }
    ];
    const list = await request(app).post("/api/payroll/price-lists").set(auth(owner.token)).send({ startsOn: "2026-01-01", rates });
    expect(list.status).toBe(201);
  });

  const settings = () =>
    request(app)
      .put("/api/pricing/settings")
      .set(auth(owner.token))
      .send({
        marginPercent: 50,
        generalAmount: 500,
        // A size M dress: 4 m of wool at 200 and 2 m of geber at 100 = 1000.
        plan: {
          prices: { Wool: 200, lining: 100 },
          charts: { womens_dress: [{ size: "M", meters: 4, lining: 2 }] },
          bought: { netela: 700, netela_tilet: 900 }
        }
      });

  const quote = (who, body) => request(app).post("/api/pricing/quote").set(auth(who.token)).send(body);
  const order = (who, extra = {}, item = {}) =>
    request(app)
      .post("/api/orders")
      .set(auth(who.token))
      .send({
        customerName: "Test",
        customerPhone: "0911000000",
        requiredCompletionDate: "2027-01-10",
        items: [dress(item)],
        ...extra
      });

  it("is off until the owner saves settings", async () => {
    const q = await quote(owner, { items: [dress()] });
    expect(q.body.enabled).toBe(false);
    expect(q.body.garments).toEqual([null]);
  });

  it("works out cost, lowest and starting price; only the owner sees the costs", async () => {
    expect((await settings()).status).toBe(200);
    // 900 embroidery + 600 sewing + 1000 fabric + 500 general = 3000; +50% = 4500; / 0.87 = 5200
    const mine = (await quote(owner, { items: [dress()] })).body.garments[0];
    expect([mine.lowest, mine.price, mine.breakdown.cost]).toEqual([4500, 5200, 3000]);
    const theirs = (await quote(reception, { items: [dress({ fabricCost: 0 })] })).body.garments[0];
    expect([theirs.lowest, theirs.breakdown]).toEqual([4500, null]);
    expect((await quote(manager, { items: [dress()] })).status).toBe(403);
    expect((await request(app).get("/api/pricing/settings").set(auth(reception.token))).status).toBe(403);
  });

  it("says what is missing instead of guessing", async () => {
    await settings();
    const g = (await quote(owner, { items: [dress({ fabricType: "Menen (cotton)" })] })).body.garments[0];
    expect(g.price).toBeNull();
    expect(g.missing.join(" ")).toMatch(/No price per meter/);
  });

  it("adds no labour for an accessory ordered with a garment, and prices a dress without embroidery", async () => {
    await settings();
    const belt = dress({ itemKind: "accessory", embroideryType: "", embroideryWidthCm: undefined });
    const g = (await quote(owner, { items: [dress(), belt] })).body.garments;
    // fabric 1000 + general 500 = 1500; +50% = 2250 -> 2300
    expect([g[1].lowest, g[1].missing]).toEqual([2300, []]);
    const plain = (await quote(owner, { items: [dress({ embroideryType: "", embroideryWidthCm: undefined })] })).body.garments[0];
    expect(plain.missing).toEqual([]);
    expect(plain.price).toBeGreaterThan(0);
  });

  it("picks the cut size from the measurements, and keeps it on the order", async () => {
    await settings();
    const size = async (measurements, extra = {}) =>
      (await quote(owner, { items: [dress({ measurements, ...extra })] })).body.garments[0];
    const body = { gender: "female", breast: "92", waist: "70", bodiceLength: "40", skirtLength: "105" };
    expect((await size(body)).size).toBe("M");
    // One measurement in a bigger size moves the whole garment up.
    expect((await size({ ...body, waist: "85" })).size).toBe("L");
    expect((await size({ ...body, breast: "130" })).size).toBe("custom");
    expect((await size({ ...body, breast: "130" }, { fabricMeters: 5 })).lowest).toBeGreaterThan(0);
    expect((await size(body, { fabricSize: "XL" })).meters).toBe(4);
    expect((await size({ gender: "female" })).missing.join(" ")).toMatch(/choose a size/);
    const res = await order(owner, {}, { unitPrice: 6000 });
    expect(res.status).toBe(201);
    const item = await prisma.orderItem.findFirst({ where: { order: res.body._id, parentItemId: null } });
    expect(item.fabricSize).toBe("M");
  });

  it("charges a netela its buying price", async () => {
    await settings();
    const netela = dress({ clothingType: "netela", clothingCode: "NETELA", itemKind: "accessory", embroideryType: "" });
    const g = (await quote(owner, { items: [dress(), netela] })).body.garments[1];
    expect(g.fabricCost).toBe(700);
  });

  it("buys a tilet netela only when there is no dress to bring one", async () => {
    await settings();
    const netela = dress({ clothingType: "Netela · Tilet Emb", clothingCode: "NETELA_TILET_EMBROIDERED", itemKind: "accessory" });
    expect((await quote(owner, { items: [dress(), netela] })).body.garments[1].fabricCost).toBe(0);
    expect((await quote(owner, { items: [netela] })).body.garments[0].fabricCost).toBe(900);
    const view = await request(app).get("/api/pricing/settings").set(auth(owner.token));
    expect(view.body.bought.map((b) => b.key)).toEqual(["netela", "netela_tilet"]);
  });

  it("holds staff to the lowest price and stores the discount", async () => {
    await settings();
    const low = await order(reception, {}, { unitPrice: 4000 });
    expect(low.status).toBe(400);
    expect(low.body.message).toMatch(/lowest price is 4500/);
    expect((await order(owner, {}, { unitPrice: 4000 })).status).toBe(201);

    const res = await order(reception, { applyDiscount: true, depositPaid: 3000 }, { unitPrice: 5200 });
    expect(res.status).toBe(201);
    // 3% for the deposit: 5200 - 156 -> 5000
    expect([res.body.totalAgreedPrice, res.body.discountAmount, res.body.discountPercent]).toEqual([5000, 200, 3]);
    const item = await prisma.orderItem.findFirst({ where: { order: res.body._id, parentItemId: null } });
    expect([item.fabricCost, item.listPrice, item.lowestPrice]).toEqual([1000, 5200, 4500]);

    const edit = await request(app).put(`/api/orders/${res.body.orderId}`).set(auth(reception.token)).send({ totalAgreedPrice: 3000 });
    expect(edit.status).toBe(400);
  });
});
