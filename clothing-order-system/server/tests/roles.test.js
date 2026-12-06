import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import express from "express";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth } from "./helpers.js";
import { seedClothingTypes } from "./fixtures.js";
import analyticsRoutes from "../src/routes/analytics.js";
import { stripMoney } from "../src/utils/redactMoney.js";

const base = { fabricType: "Wool", color: "White", neckType: "oval", handType: "normal", size: "adult" };
const shirt = { ...base, clothingCode: "SHIRT", clothingType: "Shirt", setChoice: "shirt" };

/** Any money key anywhere in a response body. */
function moneyKeys(value, found = new Set()) {
  if (Array.isArray(value)) value.forEach((v) => moneyKeys(v, found));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (["totalAgreedPrice", "depositPaid", "balance", "payments", "unitPrice", "money", "amount", "pricing", "balanceRemaining", "outstandingBalance", "outstanding", "lineTotal"].includes(k)) found.add(k);
      moneyKeys(v, found);
    }
  }
  return [...found];
}

describe("what each login can see", () => {
  let app;
  const tok = {};
  let orderId;

  beforeAll(async () => {
    await connectTestDb();
    app = createTestApp();
    app.use("/api/analytics", analyticsRoutes);
  });
  afterAll(async () => {
    await disconnectTestDb();
  });
  beforeEach(async () => {
    await clearDb();
    await seedClothingTypes();
    for (const role of ["owner", "admin", "manager", "reception"]) {
      tok[role] = (await createUser({ email: `${role}@test.local`, name: role, role })).token;
    }
    const res = await request(app)
      .post("/api/orders")
      .set(auth(tok.owner))
      .send({
        customerName: "Almaz",
        customerPhone: "0911000111",
        requiredCompletionDate: "2027-06-15",
        totalAgreedPrice: 4000,
        depositPaid: 1000,
        items: [shirt]
      });
    expect(res.status).toBe(201);
    orderId = res.body.orderId;
  });

  const get = (role, url) => request(app).get(url).set(auth(tok[role]));

  it("owner sees business totals", async () => {
    const o = await get("owner", "/api/dashboard/overview");
    expect(o.body.money.owed).toBe(3000);
    expect(o.body.attention.length + o.body.orders.open).toBeGreaterThan(0);
    expect((await get("owner", "/api/payments/owed")).body.total).toBe(3000);
    expect((await get("owner", "/api/dashboard/business")).status).toBe(200);
    expect((await get("owner", "/api/analytics/status-distribution")).status).toBe(200);
  });

  it("admin and staff see an order's balance but no business totals", async () => {
    for (const role of ["admin", "reception"]) {
      const order = await get(role, `/api/orders/${orderId}`);
      expect(order.body.totalAgreedPrice).toBe(4000);
      expect((await get(role, `/api/payments/order/${orderId}`)).body.balance).toBe(3000);
      expect((await get(role, "/api/dashboard/overview")).body.money).toBeNull();
      const owed = await get(role, "/api/payments/owed");
      expect(owed.body.rows[0].balance).toBe(3000);
      expect(owed.body.total).toBeNull();
      expect((await get(role, "/api/dashboard/business")).status).toBe(403);
      expect((await get(role, "/api/analytics/revenue-trend")).status).toBe(403);
    }
  });

  it("staff (front desk) sees no workers and cannot assign", async () => {
    expect((await get("reception", "/api/staff")).status).toBe(403);
    expect((await get("reception", "/api/production/queue")).status).toBe(403);
    const ws = (await get("reception", "/api/dashboard/overview")).body.workshop;
    expect(ws).toMatchObject({ workers: [], toSend: 0, away: 0, needsWorker: 0 });
    const pay = await request(app).post(`/api/payments/order/${orderId}`).set(auth(tok.reception)).send({ amount: 500 });
    expect(pay.status).toBe(201);
  });

  it("manager gets no money anywhere and cannot change it", async () => {
    const order = await get("manager", `/api/orders/${orderId}`);
    expect(order.status).toBe(200);
    expect(moneyKeys(order.body)).toEqual([]);
    expect(moneyKeys((await get("manager", "/api/orders")).body)).toEqual([]);
    expect(moneyKeys((await get("manager", "/api/dashboard/overview")).body)).toEqual([]);
    const scan = await get("manager", `/api/production/lookup?barcodeValue=${orderId}`);
    expect(scan.status).toBe(200);
    expect(moneyKeys(scan.body)).toEqual([]);
    expect(moneyKeys((await get("manager", "/api/customers")).body)).toEqual([]);
    expect(moneyKeys((await get("manager", "/api/order-groups")).body)).toEqual([]);
    expect((await get("manager", `/api/payments/order/${orderId}`)).status).toBe(403);
    expect((await get("manager", "/api/payments/owed")).status).toBe(403);
    expect((await request(app).post(`/api/payments/order/${orderId}`).set(auth(tok.manager)).send({ amount: 5 })).status).toBe(403);

    // Editing the order keeps the price the owner set.
    const edit = await request(app).put(`/api/orders/${orderId}`).set(auth(tok.manager)).send({ totalAgreedPrice: 1, notes: "rush" });
    expect(edit.status).toBe(200);
    expect((await get("owner", `/api/orders/${orderId}`)).body.totalAgreedPrice).toBe(4000);

    // The workshop is still theirs.
    expect((await get("manager", "/api/staff")).status).toBe(200);
    expect((await get("manager", "/api/production/queue")).status).toBe(200);
  });

  it("only an owner manages owner logins; the last owner stays", async () => {
    const mk = await request(app)
      .post("/api/users")
      .set(auth(tok.admin))
      .send({ email: "x@test.local", name: "X", role: "owner", password: "12345678" });
    expect(mk.status).toBe(403);
    const desk = await request(app)
      .post("/api/users")
      .set(auth(tok.admin))
      .send({ email: "d@test.local", name: "D", role: "reception", password: "12345678" });
    expect(desk.status).toBe(201);

    const list = (await get("owner", "/api/users")).body;
    const owner = list.find((u) => u.role === "owner");
    expect((await request(app).patch(`/api/users/${owner._id}`).set(auth(tok.admin)).send({ active: false })).status).toBe(403);
    expect((await get("manager", "/api/users")).status).toBe(403);
  });

  it("strips money keys but keeps counts named like money", () => {
    expect(stripMoney({ paid: 5, outstanding: 3, received: 2, items: [{ unitPrice: 9, name: "a" }] })).toEqual({
      received: 2,
      items: [{ name: "a" }]
    });
    expect(stripMoney({ paid: true, outstanding: "x" })).toEqual({ paid: true, outstanding: "x" });
  });
});
