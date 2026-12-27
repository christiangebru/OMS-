import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth } from "./helpers.js";
import { seedClothingTypes } from "./fixtures.js";
import { prisma } from "../src/db/prisma.js";
import { shopDate } from "../src/utils/shopDate.js";

const trouser = {
  fabricType: "Wool", color: "White", neckType: "oval", handType: "normal", size: "adult",
  clothingCode: "PANTS", clothingType: "Trouser", setChoice: "trouser", measurements: { gender: "male", waist: "82" }
};
const day = (n) => new Date(shopDate().getTime() + n * 864e5).toISOString().slice(0, 10);

describe("no date before the order was taken", () => {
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
    token = (await createUser({ email: "o@test.local", name: "Owner", role: "owner" })).token;
  });
  const create = (extra) =>
    request(app).post("/api/orders").set(auth(token)).send({ customerName: "Almaz", customerPhone: "0911000111", requiredCompletionDate: day(5), totalAgreedPrice: 5000, items: [trouser], ...extra });
  const edit = (id, body) => request(app).put(`/api/orders/${id}`).set(auth(token)).send(body);
  const pay = (id, paidAt) => request(app).post(`/api/payments/order/${id}`).set(auth(token)).send({ amount: 100, paidAt });

  it("refuses an earlier due or fitting date on a new order, and takes the same day", async () => {
    const late = await create({ requiredCompletionDate: day(-1) });
    expect(late.status).toBe(400);
    expect(late.body.message).toMatch(/due date/);
    expect((await create({ fittingDate: day(-1) })).body.message).toMatch(/fitting date/);
    expect(await prisma.order.count()).toBe(0);
    expect((await create({ requiredCompletionDate: day(0), fittingDate: day(0) })).status).toBe(201);
  });

  it("checks a changed date against the day the order was taken, not today", async () => {
    const { orderId } = (await create()).body;
    await prisma.order.update({ where: { orderId }, data: { createdAt: new Date(Date.now() - 10 * 864e5) } });
    expect((await edit(orderId, { requiredCompletionDate: day(-3) })).status).toBe(200);
    expect((await edit(orderId, { requiredCompletionDate: day(-11) })).status).toBe(400);
    expect((await edit(orderId, { fittingDate: day(-11) })).status).toBe(400);
  });

  it("an older order that already has a wrong date can still be edited", async () => {
    const { orderId } = (await create()).body;
    await prisma.order.update({ where: { orderId }, data: { requiredCompletionDate: new Date(day(-4)) } });
    expect((await edit(orderId, { requiredCompletionDate: day(-4), notes: "ok" })).status).toBe(200);
  });

  it("a payment falls between the order day and today", async () => {
    const { orderId } = (await create()).body;
    expect((await pay(orderId, `${day(-1)}T09:00:00Z`)).status).toBe(400);
    expect((await pay(orderId, `${day(1)}T09:00:00Z`)).status).toBe(400);
    expect((await pay(orderId, `${day(0)}T00:00:00Z`)).status).toBe(201);
    const money = await request(app).get(`/api/payments/order/${orderId}`).set(auth(token));
    expect(money.body.orderedAt).toBeTruthy();
  });
});
