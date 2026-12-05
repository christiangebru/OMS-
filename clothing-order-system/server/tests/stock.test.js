import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth } from "./helpers.js";
import { seedClothingTypes } from "./fixtures.js";
import { prisma } from "../src/db/prisma.js";

const base = { fabricType: "Menen", color: "White", neckType: "oval", handType: "normal", size: "adult" };
const trouser = { ...base, clothingCode: "PANTS", clothingType: "Trouser", setChoice: "trouser" };
const shirt = { ...base, clothingCode: "SHIRT", clothingType: "Shirt", setChoice: "shirt" };

describe("ready-made stock", () => {
  let app;
  const tok = {};

  beforeAll(async () => {
    await connectTestDb();
    app = createTestApp();
  });
  afterAll(async () => {
    await disconnectTestDb();
  });
  beforeEach(async () => {
    await clearDb();
    await seedClothingTypes();
    for (const role of ["owner", "manager", "reception"]) {
      tok[role] = (await createUser({ email: `${role}@test.local`, name: role, role })).token;
    }
  });

  const makeStock = (role, items) =>
    request(app)
      .post("/api/orders")
      .set(auth(tok[role]))
      .send({ forStock: true, requiredCompletionDate: "2027-02-01", depositPaid: 500, items });

  it("one piece per label, no customer, no money owed", async () => {
    const res = await makeStock("owner", [{ ...shirt, quantity: 3, unitPrice: 1800 }]);
    expect(res.status).toBe(201);
    expect(res.body.forStock).toBe(true);
    expect(res.body.totalAgreedPrice).toBe(0);
    expect(res.body.depositPaid).toBe(0);
    const pieces = res.body.items.filter((i) => i.itemKind !== "part");
    expect(pieces).toHaveLength(3);
    expect(new Set(pieces.map((p) => p.barcodeValue)).size).toBe(3);
    expect(pieces.every((p) => p.quantity === 1 && p.unitPrice === 1800)).toBe(true);

    // The stock record is not a customer, and owes nothing.
    expect(await prisma.customer.count({ where: { isStock: false } })).toBe(0);
    expect((await request(app).get("/api/payments/owed").set(auth(tok.owner))).body.rows).toHaveLength(0);
    const ov = (await request(app).get("/api/dashboard/overview").set(auth(tok.owner))).body;
    expect(ov.orders.open).toBe(0);
    expect(ov.stock).toEqual({ inProduction: 3, inStock: 0 });

    // A second stock order uses the same stock record.
    await makeStock("owner", [{ ...trouser, quantity: 1, unitPrice: 900 }]);
    expect(await prisma.customer.count({ where: { isStock: true } })).toBe(1);
  });

  it("lists pieces; a finished piece is in stock; staff sets prices, the manager sees none", async () => {
    const res = await makeStock("manager", [{ ...trouser, quantity: 2, unitPrice: 999 }]);
    expect(res.status).toBe(201);
    const [first] = res.body.items;
    expect(first.unitPrice).toBeUndefined(); // the manager sees no prices

    // Trousers are made by the outside maker: back from the maker = finished.
    await request(app).post(`/api/off-site/items/${first._id}/send`).set(auth(tok.owner)).send({ offSiteHandlerName: "Kassa" });
    await request(app).post(`/api/off-site/items/${first._id}/back`).set(auth(tok.owner)).send({});

    let list = (await request(app).get("/api/stock").set(auth(tok.reception))).body;
    expect(list.counts).toEqual({ in_production: 1, in_stock: 1, sold: 0 });
    expect(list.pieces.every((p) => p.unitPrice === 0)).toBe(true); // the manager could not set a price

    const set = await request(app).patch(`/api/stock/items/${first._id}/price`).set(auth(tok.reception)).send({ price: 1500 });
    expect(set.status).toBe(200);
    list = (await request(app).get("/api/stock").set(auth(tok.owner))).body;
    expect(list.pieces.find((p) => p._id === first._id)).toMatchObject({ unitPrice: 1500, status: "in_stock" });

    const asManager = (await request(app).get("/api/stock").set(auth(tok.manager))).body;
    expect(asManager.pieces[0].unitPrice).toBeUndefined();
    expect((await request(app).patch(`/api/stock/items/${first._id}/price`).set(auth(tok.manager)).send({ price: 1 })).status).toBe(403);
  });

  it("refuses a price on a customer's garment", async () => {
    const res = await request(app)
      .post("/api/orders")
      .set(auth(tok.owner))
      .send({ customerName: "Almaz", customerPhone: "0911000111", requiredCompletionDate: "2027-02-01", items: [shirt] });
    const item = res.body.items[0];
    expect((await request(app).patch(`/api/stock/items/${item._id}/price`).set(auth(tok.owner)).send({ price: 10 })).status).toBe(404);
  });
});

describe("showroom", () => {
  let app;
  const tok = {};

  beforeAll(async () => {
    await connectTestDb();
    app = createTestApp();
  });
  afterAll(async () => {
    await disconnectTestDb();
  });
  beforeEach(async () => {
    await clearDb();
    await seedClothingTypes();
    for (const role of ["owner", "manager", "reception"]) {
      tok[role] = (await createUser({ email: `${role}@test.local`, name: role, role })).token;
    }
  });

  async function finishedTrousers(n, price) {
    const res = await request(app)
      .post("/api/orders")
      .set(auth(tok.owner))
      .send({ forStock: true, requiredCompletionDate: "2027-02-01", items: [{ ...trouser, quantity: n, unitPrice: price }] });
    for (const it of res.body.items) {
      await request(app).post(`/api/off-site/items/${it._id}/send`).set(auth(tok.owner)).send({ offSiteHandlerName: "Kassa" });
      await request(app).post(`/api/off-site/items/${it._id}/back`).set(auth(tok.owner)).send({});
    }
    return res.body.items;
  }

  it("scanning tells a ready-made piece from a customer's garment", async () => {
    const [piece] = await finishedTrousers(1, 2200);
    const look = await request(app).get(`/api/showroom/lookup?code=${piece.barcodeValue}`).set(auth(tok.reception));
    expect(look.status).toBe(200);
    expect(look.body.kind).toBe("ready_made");
    expect(look.body.piece).toMatchObject({ unitPrice: 2200, status: "in_stock", clothingType: "Trouser" });

    const custom = await request(app)
      .post("/api/orders")
      .set(auth(tok.owner))
      .send({ customerName: "Almaz", customerPhone: "0911000111", requiredCompletionDate: "2027-02-01", totalAgreedPrice: 3000, items: [shirt] });
    const c = await request(app).get(`/api/showroom/lookup?code=${custom.body.items[0].barcodeValue}`).set(auth(tok.reception));
    expect(c.body.kind).toBe("custom");
    expect(c.body.order.customer.name).toBe("Almaz");
    expect(c.body.order.balance).toBe(3000);
    expect((await request(app).get(`/api/showroom/lookup?code=${custom.body.orderId}`).set(auth(tok.reception))).body.kind).toBe("custom");

    // The manager sees what it is, but no price.
    const m = await request(app).get(`/api/showroom/lookup?code=${piece.barcodeValue}`).set(auth(tok.manager));
    expect(m.body.piece.unitPrice).toBeUndefined();
    expect(m.body.order.balance).toBeUndefined();
  });

  it("sells finished pieces on one receipt; they leave stock and count as money in", async () => {
    const pieces = await finishedTrousers(2, 1500);
    const sale = await request(app)
      .post("/api/showroom/sales")
      .set(auth(tok.reception))
      .send({ itemIds: pieces.map((p) => p._id), method: "telebirr", customerName: "Walk-in" });
    expect(sale.status).toBe(201);
    expect(sale.body).toMatchObject({ saleNo: "SALE-0001", saleTotal: 3000, method: "telebirr", soldBy: "reception" });
    expect(sale.body.pieces).toHaveLength(2);

    const stock = (await request(app).get("/api/stock").set(auth(tok.owner))).body;
    expect(stock.counts).toEqual({ in_production: 0, in_stock: 0, sold: 2 });
    expect((await request(app).get(`/api/showroom/lookup?code=${pieces[0].barcodeValue}`).set(auth(tok.owner))).body.piece.sale.saleNo).toBe("SALE-0001");

    // Selling it again, or by the manager, is refused.
    expect((await request(app).post("/api/showroom/sales").set(auth(tok.reception)).send({ itemIds: [pieces[0]._id] })).status).toBe(400);
    expect((await request(app).post("/api/showroom/sales").set(auth(tok.manager)).send({ itemIds: [pieces[0]._id] })).status).toBe(403);

    const today = (await request(app).get("/api/showroom/sales/today").set(auth(tok.reception))).body;
    expect(today.saleTotal).toBe(3000);
    const ov = (await request(app).get("/api/dashboard/overview").set(auth(tok.owner))).body;
    expect(ov.money.receivedToday).toBe(3000);
    expect(ov.money.shopSalesThisWeek).toBe(3000);
  });

  it("refuses unfinished, unpriced or customer pieces", async () => {
    const res = await request(app)
      .post("/api/orders")
      .set(auth(tok.owner))
      .send({ forStock: true, requiredCompletionDate: "2027-02-01", items: [{ ...trouser, quantity: 1, unitPrice: 900 }] });
    const sell = (ids) => request(app).post("/api/showroom/sales").set(auth(tok.owner)).send({ itemIds: ids });
    const notDone = await sell([res.body.items[0]._id]);
    expect(notDone.status).toBe(400);
    expect(notDone.body.message).toMatch(/not finished/);
    expect(await prisma.sale.count()).toBe(0); // nothing half-recorded

    const [noPrice] = await finishedTrousers(1, 0);
    expect((await sell([noPrice._id])).body.message).toMatch(/no price/);

    const custom = await request(app)
      .post("/api/orders")
      .set(auth(tok.owner))
      .send({ customerName: "Almaz", customerPhone: "0911000111", requiredCompletionDate: "2027-02-01", items: [shirt] });
    expect((await sell([custom.body.items[0]._id])).body.message).toMatch(/not for sale/);
  });
});
