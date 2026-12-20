import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth } from "./helpers.js";
import { seedClothingTypes } from "./fixtures.js";
import { prisma } from "../src/db/prisma.js";

describe("safe saving", () => {
  let app, owner;
  beforeAll(async () => {
    await connectTestDb();
    app = createTestApp();
  });
  afterAll(disconnectTestDb);
  beforeEach(async () => {
    await clearDb();
    await seedClothingTypes();
    owner = await createUser({ email: "o@test.com", name: "Owner", role: "owner" });
  });

  const item = (extra = {}) => ({
    clothingCode: "DRESS",
    clothingType: "womens_dress",
    fabricType: "Wool",
    color: "White",
    neckType: "oval",
    handType: "normal",
    size: "adult",
    quantity: 1,
    ...extra
  });
  const save = (body = {}) =>
    request(app)
      .post("/api/orders")
      .set(auth(owner.token))
      .send({
        customerName: "Almaz",
        customerPhone: "0911223344",
        requiredCompletionDate: "2027-01-10",
        totalAgreedPrice: 5000,
        depositPaid: 2000,
        items: [item()],
        ...body
      });

  it("makes one order and one deposit however often the same save arrives", async () => {
    const first = await save({ clientRequestId: "a1" });
    const again = await save({ clientRequestId: "a1" });
    expect([first.status, again.status, again.body.replayed]).toEqual([201, 200, true]);
    expect(again.body.orderId).toBe(first.body.orderId);
    const both = await Promise.all([save({ clientRequestId: "b2" }), save({ clientRequestId: "b2" })]);
    expect(both.map((r) => [r.status < 300, r.body.message || r.body.error || ""])).toEqual([[true, ""], [true, ""]]);
    expect(both[0].body.orderId).toBe(both[1].body.orderId);
    expect([await prisma.order.count(), await prisma.payment.count()]).toEqual([2, 2]);
  });

  it("takes a retried payment once", async () => {
    const { body } = await save();
    const pay = (amount) =>
      request(app).post(`/api/payments/order/${body.orderId}`).set(auth(owner.token)).send({ amount, clientRequestId: "p1" });
    expect((await pay(500)).status).toBe(201);
    const again = await pay(500);
    expect([again.status, again.body.paid]).toEqual([200, 2500]);
    expect((await pay(600)).status).toBe(409);
    expect(await prisma.payment.count()).toBe(2);
  });

  it("keeps the tilet details through an edit that does not send them", async () => {
    const made = (await save({ items: [item({ color: "Sky blue", tiletColor: "Gold", tiletPattern: "No. 12" })] })).body;
    const [garment] = made.items;
    const res = await request(app)
      .put(`/api/orders/${made.orderId}`)
      .set(auth(owner.token))
      .send({ items: [item({ _id: garment._id })] });
    expect([res.body.items[0].tiletColor, res.body.items[0].tiletPattern]).toEqual(["Gold", "No. 12"]);
  });

  it("carries an edit through to the part labels", async () => {
    const made = (await save({ partLabelMode: "all" })).body;
    const garment = made.items.find((i) => i.itemKind !== "part");
    const res = await request(app)
      .put(`/api/orders/${made.orderId}`)
      .set(auth(owner.token))
      .send({ items: [item({ _id: garment._id, color: "Beige", measurements: { gender: "female", waist: "80" } })] });
    expect(res.status).toBe(200);
    const parts = await prisma.orderItem.findMany({ where: { parentItemId: garment._id } });
    expect(parts.length).toBeGreaterThan(0);
    for (const p of parts) expect([p.color, p.measurements.waist]).toEqual(["Beige", "80"]);
  });
});
