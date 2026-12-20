import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth } from "./helpers.js";
import { seedClothingTypes } from "./fixtures.js";
import { prisma } from "../src/db/prisma.js";

const base = { fabricType: "Wool", color: "White", neckType: "oval", handType: "normal", size: "adult" };
const trouser = { ...base, clothingCode: "PANTS", clothingType: "Trouser", setChoice: "trouser", measurements: { gender: "male", waist: "82" } };
const shirt = { ...base, clothingCode: "SHIRT", clothingType: "Shirt", setChoice: "shirt" };

const DAY = 24 * 60 * 60 * 1000;

describe("owner overview", () => {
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
    token = (await createUser({ email: "m@test.local", name: "Manager", role: "owner" })).token;
  });

  const createOrder = (items, extra = {}) =>
    request(app)
      .post("/api/orders")
      .set(auth(token))
      .send({ customerName: "Almaz", customerPhone: "0911000111", requiredCompletionDate: "2027-06-15", items, ...extra });
  const overview = () => request(app).get("/api/dashboard/overview").set(auth(token));

  it("counts orders (not garments) as late, due, ready, with money owed", async () => {
    // Late: three garments, due yesterday, nothing finished — counted once.
    const late = await createOrder([shirt, shirt, trouser], { totalAgreedPrice: 6000, depositPaid: 1000 });
    await prisma.order.update({ where: { orderId: late.body.orderId }, data: { requiredCompletionDate: new Date(Date.now() - 2 * DAY) } });

    // Due in three days.
    const due = await createOrder([shirt], { totalAgreedPrice: 2000, depositPaid: 2000 });
    await prisma.order.update({ where: { orderId: due.body.orderId }, data: { requiredCompletionDate: new Date(Date.now() + 3 * DAY) } });

    // Ready: the trouser came back from the maker.
    const ready = await createOrder([trouser], { totalAgreedPrice: 3000, depositPaid: 500 });
    const item = ready.body.items[0];
    await request(app).post(`/api/off-site/items/${item._id}/send`).set(auth(token)).send({ offSiteHandlerName: "Kassa" });
    await request(app).post(`/api/off-site/items/${item._id}/back`).set(auth(token)).send({});

    // Far in the future, not started.
    await createOrder([shirt], { totalAgreedPrice: 1000, depositPaid: 0 });

    const res = await overview();
    expect(res.status).toBe(200);
    expect(res.body.orders).toMatchObject({ open: 4, late: 1, due: 1, ready: 1 });
    expect(res.body.orders.inProduction + res.body.orders.notStarted).toBe(3);

    expect(res.body.attention.map((a) => [a.orderId, a.state])).toEqual([
      [late.body.orderId, "late"],
      [ready.body.orderId, "ready"],
      [due.body.orderId, "due"]
    ]);
    const lateRow = res.body.attention[0];
    expect(lateRow).toMatchObject({ garments: 3, done: 0, balance: 5000 });
    expect(res.body.attention[1]).toMatchObject({ garments: 1, done: 1, balance: 2500 });

    expect(res.body.money.owed).toBe(5000 + 2500 + 1000);
    expect(res.body.money.owedOrders).toBe(3);
    expect(res.body.money.receivedThisWeek).toBe(1000 + 2000 + 500);
    expect(res.body.money.weeks).toHaveLength(8);
    expect(res.body.money.newOrdersThisWeek).toBe(4);
  });

  it("lists what to chase: late back from the maker, or still out close to the due date", async () => {
    const send = async (due, expectedReturnAt, handler) => {
      const o = await createOrder([trouser]);
      await prisma.order.update({ where: { orderId: o.body.orderId }, data: { requiredCompletionDate: new Date(Date.now() + due * DAY) } });
      await request(app)
        .post(`/api/off-site/items/${o.body.items[0]._id}/send`)
        .set(auth(token))
        .send({ offSiteHandlerName: handler, expectedReturnAt: new Date(Date.now() + expectedReturnAt * DAY).toISOString() });
    };
    await send(30, 10, "On time");
    await send(30, -2, "Late");
    await send(3, 2, "Tight");
    await send(30, 0, "Due back today");

    const { makers } = (await overview()).body.workshop;
    expect(makers.map((m) => [m.handlerName, m.overdue])).toEqual([["Late", true], ["Tight", false]]);
  });

  it("is empty but well-formed with no orders", async () => {
    const res = await overview();
    expect(res.status).toBe(200);
    expect(res.body.orders.open).toBe(0);
    expect(res.body.attention).toEqual([]);
    expect(res.body.money.owed).toBe(0);
    expect(res.body.money.oldestOwed).toBeNull();
  });
});
