import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth } from "./helpers.js";
import { seedClothingTypes } from "./fixtures.js";
import { prisma } from "../src/db/prisma.js";

const base = { fabricType: "Wool", color: "White", neckType: "oval", handType: "normal", size: "adult" };
const trouser = { ...base, clothingCode: "PANTS", clothingType: "Trouser", setChoice: "trouser", measurements: { gender: "male", waist: "82" } };
const shirt = { ...base, clothingCode: "SHIRT", clothingType: "Shirt", setChoice: "shirt" };

describe("payments and handing over", () => {
  let app;
  let token;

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
    token = (await createUser({ email: "m@test.local", name: "Manager", role: "manager" })).token;
  });

  const createOrder = (items, extra = {}) =>
    request(app)
      .post("/api/orders")
      .set(auth(token))
      .send({ customerName: "Almaz", customerPhone: "0911000111", requiredCompletionDate: "2027-01-15", items, ...extra });
  const money = (orderId) => request(app).get(`/api/payments/order/${orderId}`).set(auth(token));
  const pay = (orderId, body) => request(app).post(`/api/payments/order/${orderId}`).set(auth(token)).send(body);
  async function finishTrouser(id) {
    await request(app).post(`/api/off-site/items/${id}/send`).set(auth(token)).send({ offSiteHandlerName: "Kassa" });
    await request(app).post(`/api/off-site/items/${id}/back`).set(auth(token)).send({});
  }

  it("the deposit is the first payment; more payments lower the balance", async () => {
    const res = await createOrder([trouser], { totalAgreedPrice: 5000, depositPaid: 2000, depositMethod: "telebirr" });
    expect(res.status).toBe(201);
    expect(res.body.depositPaid).toBe(2000);

    let m = await money(res.body.orderId);
    expect(m.body.payments).toHaveLength(1);
    expect(m.body.payments[0]).toMatchObject({ amount: 2000, method: "telebirr", note: "Deposit" });
    expect(m.body.balance).toBe(3000);

    const p = await pay(res.body.orderId, { amount: 1500, method: "cash" });
    expect(p.status).toBe(201);
    expect(p.body.paid).toBe(3500);
    expect(p.body.balance).toBe(1500);
    expect(p.body.payments[1].recordedBy).toBe("Manager");

    expect((await pay(res.body.orderId, { amount: 0 })).status).toBe(400);
    expect((await pay(res.body.orderId, { amount: 10, method: "bitcoin" })).status).toBe(400);

    // A payment entered by mistake can be removed.
    const del = await request(app).delete(`/api/payments/${p.body.payments[1]._id}`).set(auth(token));
    expect(del.body.paid).toBe(2000);
    const order = await prisma.order.findUnique({ where: { orderId: res.body.orderId } });
    expect(order.depositPaid).toBe(2000);
  });

  it("changing the deposit on edit is kept as a correction, and old deposits get a history row", async () => {
    const res = await createOrder([trouser], { totalAgreedPrice: 5000, depositPaid: 1000 });
    const edit = await request(app).put(`/api/orders/${res.body.orderId}`).set(auth(token)).send({ depositPaid: 1200 });
    expect(edit.status).toBe(200);
    let m = await money(res.body.orderId);
    expect(m.body.paid).toBe(1200);
    expect(m.body.payments.map((p) => p.amount)).toEqual([1000, 200]);

    // Money written straight on an order (no payment rows) shows up as one earlier payment.
    const raw = await prisma.order.update({ where: { orderId: res.body.orderId }, data: { depositPaid: 1700 } });
    m = await money(raw.orderId);
    expect(m.body.payments).toHaveLength(3);
    expect(m.body.payments.reduce((s, p) => s + p.amount, 0)).toBe(1700);
  });

  it("part delivery: hand over the finished trouser now, the shirt later", async () => {
    const res = await createOrder([shirt, trouser], { mensGarmentSet: "both", totalAgreedPrice: 9000 });
    expect(res.status).toBe(201);
    const t = res.body.items.find((i) => i.clothingType === "Trouser");
    const s = res.body.items.find((i) => i.clothingType === "Shirt");

    const early = await request(app).post(`/api/payments/order/${res.body.orderId}/hand-over`).set(auth(token)).send({ itemIds: [t._id] });
    expect(early.status).toBe(400); // not finished yet

    await finishTrouser(t._id);
    const ok = await request(app).post(`/api/payments/order/${res.body.orderId}/hand-over`).set(auth(token)).send({ itemIds: [t._id] });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ handedOver: 1, left: 1, delivered: false });

    const notDone = await request(app).post(`/api/payments/order/${res.body.orderId}/hand-over`).set(auth(token)).send({ itemIds: [s._id] });
    expect(notDone.status).toBe(400);

    // Owed list: unpaid, 1 of 2 handed over.
    const owed = await request(app).get("/api/payments/owed").set(auth(token));
    expect(owed.body.rows[0]).toMatchObject({ orderId: res.body.orderId, balance: 9000, handedOver: 1, garments: 2 });

    // Handed-over garments leave the floor.
    const q = await request(app).get("/api/production/queue?lite=1").set(auth(token));
    expect(q.body.items.map((r) => r.itemId)).not.toContain(t._id);
  });

  it("handing over the last garment delivers the order; it stays on the owed list", async () => {
    const res = await createOrder([trouser], { totalAgreedPrice: 4000, depositPaid: 1000 });
    const id = res.body.items[0]._id;
    await finishTrouser(id);
    const r = await request(app).post(`/api/payments/order/${res.body.orderId}/hand-over`).set(auth(token)).send({ itemIds: [id] });
    expect(r.body.delivered).toBe(true);
    const order = await prisma.order.findUnique({ where: { orderId: res.body.orderId } });
    expect(order.productionStatus).toBe("delivered");
    const owed = await request(app).get("/api/payments/owed").set(auth(token));
    expect(owed.body.rows.map((x) => x.orderId)).toContain(res.body.orderId);
    expect(owed.body.total).toBe(3000);
  });

  it("overview revenue counts money received, not order totals", async () => {
    const res = await createOrder([trouser], { totalAgreedPrice: 5000, depositPaid: 2000 });
    await pay(res.body.orderId, { amount: 500, method: "cash" });
    const biz = await request(app).get("/api/dashboard/business?range=month").set(auth(token));
    expect(biz.status).toBe(200);
    expect(biz.body.kpis.received).toBe(2500);
    expect(biz.body.kpis.revenue).toBe(2500);
    expect(biz.body.kpis.orderValue).toBe(5000);
    expect(biz.body.kpis.outstanding).toBe(2500);
  });

  it("counter pickup: one scan packs and delivers a finished order", async () => {
    const res = await createOrder([trouser], { totalAgreedPrice: 3000, depositPaid: 3000 });
    await finishTrouser(res.body.items[0]._id);
    const r = await request(app)
      .post("/api/production/scan")
      .set(auth(token))
      .send({ barcodeValue: res.body.orderId, stage: "DELIVERED" });
    expect(r.status).toBe(200);
    expect(r.body.message).toMatch(/Delivered/);
    const order = await prisma.order.findUnique({ where: { orderId: res.body.orderId } });
    expect(order.productionStatus).toBe("delivered");
    expect(order.packedAt).not.toBeNull();
    const items = await prisma.orderItem.findMany({ where: { order: order.id } });
    expect(items.every((i) => i.handedOverAt)).toBe(true);
  });

  it("an unfinished order still cannot be handed over in one scan", async () => {
    const res = await createOrder([shirt, trouser], { mensGarmentSet: "both", totalAgreedPrice: 9000 });
    const r = await request(app)
      .post("/api/production/scan")
      .set(auth(token))
      .send({ barcodeValue: res.body.orderId, stage: "DELIVERED" });
    expect(r.status).toBe(400);
  });

  it("lists a customer's payments across orders, newest first", async () => {
    const a = await createOrder([trouser], { totalAgreedPrice: 3000, depositPaid: 1000 });
    await pay(a.body.orderId, { amount: 500, method: "telebirr" });
    const order = await prisma.order.findUnique({ where: { orderId: a.body.orderId } });
    const r = await request(app).get(`/api/payments/customer/${order.customerId}`).set(auth(token));
    expect(r.status).toBe(200);
    expect(r.body.payments.map((p) => p.amount)).toEqual([500, 1000]);
    expect(r.body.payments[0].orderId).toBe(a.body.orderId);
  });
});
