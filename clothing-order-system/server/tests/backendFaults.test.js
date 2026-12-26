import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth, prisma } from "./helpers.js";
import { seedClothingTypes, seedOrderWithItem, createStaff } from "./fixtures.js";
import { clearLoginLimits } from "../src/utils/loginLimit.js";

describe("faults found in the backend review", () => {
  let app, manager, owner, desk;
  beforeAll(async () => {
    await connectTestDb();
    app = createTestApp();
  });
  afterAll(disconnectTestDb);
  beforeEach(async () => {
    clearLoginLimits();
    await clearDb();
    await seedClothingTypes();
    manager = await createUser({ email: "m@t.local", name: "M", role: "manager" });
    owner = await createUser({ email: "o@t.local", name: "O", role: "owner" });
    desk = await createUser({ email: "r@t.local", name: "R", role: "reception" });
  });
  const post = (path, token, body = {}) => request(app).post(path).set(auth(token)).send(body);
  const put = (order, token, body) => request(app).put(`/api/orders/${order.orderId}`).set(auth(token)).send(body);
  const scan = (bc, stage, staffId, extra) => post("/api/production/scan", manager.token, { barcodeValue: bc, stage, staffId, ...extra });
  const saved = (order) => prisma.order.findUnique({ where: { id: order._id } });

  it("counts both payments saved at the same moment", async () => {
    for (let i = 0; i < 6; i++) {
      const { order } = await seedOrderWithItem({ totalAgreedPrice: 1000 });
      const rs = await Promise.all([200, 300].map((amount) => post(`/api/payments/order/${order.orderId}`, desk.token, { amount })));
      expect(rs.map((r) => r.status)).toEqual([201, 201]);
      expect((await saved(order)).depositPaid).toBe(500);
    }
  });

  it("puts right a paid total that lost a payment", async () => {
    const { order } = await seedOrderWithItem({ totalAgreedPrice: 1000 });
    await post(`/api/payments/order/${order.orderId}`, desk.token, { amount: 600 });
    await prisma.order.update({ where: { id: order._id }, data: { depositPaid: 200 } });
    const r = await request(app).get(`/api/payments/order/${order.orderId}`).set(auth(desk.token));
    expect(r.body.payments).toHaveLength(1);
    expect((await saved(order)).depositPaid).toBe(600);
  });

  it("keeps garment prices when a manager edits the order", async () => {
    const { order, item } = await seedOrderWithItem({ totalAgreedPrice: 100 });
    const seen = await request(app).get(`/api/orders/${order.orderId}`).set(auth(manager.token));
    const garment = { ...seen.body.items[0], unitPrice: null, color: "blue", quantity: 2 };
    expect((await put(order, manager.token, { items: [garment] })).status).toBe(200);
    const after = await prisma.orderItem.findUnique({ where: { id: item._id } });
    expect([after.color, after.unitPrice, after.lineTotal]).toEqual(["blue", 100, 200]);
    expect((await saved(order)).totalRevenue).toBe(200);
    const { _id, id, ...unnamed } = garment;
    expect((await put(order, manager.token, { items: [unnamed] })).status).toBe(409);
    expect((await put(order, owner.token, { items: [{ ...garment, unitPrice: 0 }] })).status).toBe(200);
    expect((await prisma.orderItem.findUnique({ where: { id: item._id } })).unitPrice).toBe(0);
  });

  it("never does the opposite when a scan is sent again", async () => {
    const { item, staff } = await seedOrderWithItem();
    const go = (expect) => scan(item.barcodeValue, "SEWING_CUTTING", staff._id, { expect });
    expect((await go("check_in")).body.action).toBe("check_in");
    expect((await go("check_in")).status).toBe(409);
    expect((await go("check_out")).body.action).toBe("check_out");
    expect((await go("check_out")).status).toBe(409);
  });

  it("lets only one of two scans at the same moment through", async () => {
    for (let i = 0; i < 6; i++) {
      const { item, staff } = await seedOrderWithItem();
      const both = () => Promise.all([1, 2].map(() => scan(item.barcodeValue, "SEWING_CUTTING", staff._id, { expect: "check_in" })));
      expect((await both()).map((r) => r.status).sort()).toEqual([200, 409]);
      expect(await prisma.stageCheckpoint.count({ where: { orderItemId: item._id } })).toBe(1);
    }
  });

  it("undoes a scan that paid workers, and pays again when it is done again", async () => {
    await post("/api/payroll/price-lists", owner.token, {
      startsOn: "2026-01-01",
      rates: [
        { kind: "embroidery", embroideryType: "neck_wrists", widthBand: "40-49", minPrice: 800, maxPrice: 1000 },
        { kind: "design", clothingType: "womens_dress", sizeGroup: "adult", minPrice: 200 }
      ]
    });
    const { item } = await seedOrderWithItem({ clothingType: "womens_dress" });
    await prisma.orderItem.update({ where: { id: item._id }, data: { embroideryType: "neck_wrists", embroideryWidthCm: 45, embroideryDensity: "normal" } });
    const w = await createStaff({ name: "W", stages: ["SEWING_CUTTING", "DESIGN", "EMBROIDERY"] });
    for (const st of ["SEWING_CUTTING", "DESIGN"]) for (const _ of [1, 2]) expect((await scan(item.barcodeValue, st, w._id)).status).toBe(200);
    await scan(item.barcodeValue, "EMBROIDERY", w._id);
    const amounts = async () => (await prisma.payLine.findMany()).map((l) => Number(l.amount)).sort((a, b) => a - b);
    const out = await scan(item.barcodeValue, "EMBROIDERY", w._id);
    expect(await amounts()).toEqual([-200, 200, 900]);
    expect((await post(`/api/undo/${out.body.undo}`, manager.token)).status).toBe(200);
    expect(await amounts()).toEqual([200]);
    expect((await scan(item.barcodeValue, "EMBROIDERY", w._id)).body.action).toBe("check_out");
    expect(await amounts()).toEqual([-200, 200, 900]);
  });

  it("still refuses to change or delete pay lines", async () => {
    const w = await createStaff({ name: "W" });
    await post(`/api/payroll/staff/${w._id}/lines`, owner.token, { type: "advance", amount: 50 });
    const line = await prisma.payLine.findFirst();
    const old = await prisma.payLine.create({
      data: { staffId: w._id, type: "earning", amount: 5, orderDbId: "x", uniqueKey: "old", at: new Date(Date.now() - 16 * 60000) }
    });
    const fresh = await prisma.payLine.create({ data: { staffId: w._id, type: "earning", amount: 5, orderDbId: "x", uniqueKey: "new" } });
    await expect(prisma.payLine.delete({ where: { id: fresh.id } })).rejects.toThrow();
    for (const id of [line.id, old.id]) {
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.undo', 'on', true)`;
          await tx.payLine.delete({ where: { id } });
        })
      ).rejects.toThrow();
    }
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.undo', 'on', true)`;
        await tx.payLine.update({ where: { id: fresh.id }, data: { amount: 9 } });
      })
    ).rejects.toThrow();
  });

  it("holds the front desk to its limits", async () => {
    const { order } = await seedOrderWithItem({ totalAgreedPrice: 1000 });
    await post(`/api/payments/order/${order.orderId}`, desk.token, { amount: 600 });
    expect((await put(order, desk.token, { depositPaid: 0 })).status).toBe(403);
    expect((await put(order, desk.token, { productionStatus: "delivered" })).status).toBe(403);
    expect(await saved(order)).toMatchObject({ depositPaid: 600, productionStatus: "pending" });
    expect((await put(order, owner.token, { depositPaid: 500 })).status).toBe(200);
  });

  it("keeps price changes out of a manager's activity log", async () => {
    const { order } = await seedOrderWithItem({ totalAgreedPrice: 1000 });
    await put(order, owner.token, { totalAgreedPrice: 777 });
    const log = async (u) => (await request(app).get("/api/dashboard/production-logs").set(auth(u.token))).body.filter((l) => l.action === "price_change").length;
    expect([await log(manager), await log(owner)]).toEqual([0, 1]);
  });

  it("stops guessing passwords, without locking out other places at once", async () => {
    const login = (password, from) => request(app).post("/api/auth/login").set("cf-connecting-ip", from).send({ login: "o@t.local", password });
    for (let i = 0; i < 7; i++) expect((await login("wrong", "1.1.1.1")).status).toBe(401);
    expect((await login("password123", "1.1.1.1")).status).toBe(200); // starts afresh
    for (let i = 0; i < 8; i++) expect((await login("wrong", "1.1.1.1")).status).toBe(401);
    expect((await login("password123", "1.1.1.1")).status).toBe(429);
    expect((await login("password123", "2.2.2.2")).status).toBe(200);
  });

  it("signs out the other devices when the password changes", async () => {
    const login = async (password) => (await request(app).post("/api/auth/login").send({ login: "r@t.local", password })).body.token;
    const me = async (token) => (await request(app).get("/api/auth/me").set(auth(token))).status;
    const [here, there] = [await login("password123"), await login("password123")];
    const r = await post("/api/auth/account", here, { current: "password123", next: "brandnew123" });
    expect([await me(there), await me(here), await me(r.body.token)]).toEqual([401, 401, 200]);
    expect(JSON.stringify((await request(app).get("/api/auth/me").set(auth(r.body.token))).body)).not.toMatch(/hash/i);
    // Signed in before this check existed: stays signed in until it runs out.
    expect(await me(desk.token)).toBe(200);
  });
});
