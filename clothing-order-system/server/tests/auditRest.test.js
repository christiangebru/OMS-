import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth } from "./helpers.js";
import { seedClothingTypes, createStaff } from "./fixtures.js";
import { prisma } from "../src/db/prisma.js";

describe("send back, cancel, price reason, own fabric, waiting", () => {
  let app, owner, manager;
  beforeAll(async () => {
    await connectTestDb();
    app = createTestApp();
  });
  afterAll(disconnectTestDb);
  beforeEach(async () => {
    await clearDb();
    await seedClothingTypes();
    owner = await createUser({ email: "o@test.com", name: "Owner", role: "owner" });
    manager = await createUser({ email: "m@test.com", name: "Manager", role: "manager" });
  });

  const item = (extra = {}) => ({
    clothingCode: "DRESS",
    clothingType: "dress",
    fabricType: "Wool",
    color: "White",
    neckType: "oval",
    handType: "normal",
    size: "adult",
    quantity: 1,
    ...extra
  });
  const call = (method, url, who = owner, body) => request(app)[method](url).set(auth(who.token)).send(body);
  const save = (body = {}) =>
    call("post", "/api/orders", owner, {
      customerName: "Almaz",
      customerPhone: "0911223344",
      requiredCompletionDate: "2027-01-10",
      totalAgreedPrice: 5000,
      depositPaid: 2000,
      items: [item()],
      ...body
    });

  it("sends a finished garment back to a worker and returns it to the showroom", async () => {
    const made = (await save()).body;
    const id = made.items[0]._id;
    const staff = await createStaff({ name: "Kebede", stages: ["SEWING_CUTTING", "FINAL_SEWING", "FINISHING", "DESIGN", "EMBROIDERY"] });
    const staffId = String(staff._id || staff.id);
    const code = `${made.orderId}-1`;
    const scan = (stage) => call("post", "/api/production/scan", owner, { barcodeValue: code, stage, staffId, adminOverride: false });
    const early = await call("post", `/api/production/items/${id}/send-back`, owner, { stage: "FINAL_SEWING", staffId, reason: "Tighter waist" });
    expect(early.status).toBe(400);
    const state = async () => (await call("get", `/api/production/lookup?barcodeValue=${code}`)).body;
    for (const stage of ["SEWING_CUTTING", "DESIGN", "EMBROIDERY", "FINAL_SEWING", "FINISHING"]) {
      expect((await scan(stage)).status).toBe(200);
      expect((await scan(stage)).status).toBe(200);
    }
    expect((await scan("SHOWROOM")).status).toBe(200);

    const back = await call("post", `/api/production/items/${id}/send-back`, manager, { stage: "FINAL_SEWING", staffId, reason: "Tighter waist" });
    expect(back.status).toBe(200);
    const s1 = await state(); expect(s1.scanDetails.timing.currentStage).toBe("FINAL_SEWING");
    expect((await call("get", `/api/orders/${made.orderId}`)).body.productionStatus).not.toMatch(/completed|delivered/);
    expect((await scan("FINAL_SEWING")).body.action).toBe("check_out");
    expect((await scan("SHOWROOM")).status).toBe(200);
    const s2 = await state(); expect(s2.scanDetails.timing.currentStage).toBe("SHOWROOM");
  });

  it("cancels an order: off the work lists, refund recorded, can be restored", async () => {
    const made = (await save()).body;
    expect((await call("post", `/api/orders/${made.orderId}/cancel`, manager, { reason: "x" })).status).toBe(403);
    expect((await call("post", `/api/orders/${made.orderId}/cancel`, owner, { reason: "Changed mind", refund: 9000 })).status).toBe(400);
    const done = await call("post", `/api/orders/${made.orderId}/cancel`, owner, { reason: "Changed mind", refund: 500 });
    expect([done.status, done.body.depositPaid, Boolean(done.body.cancelledAt)]).toEqual([200, 1500, true]);
    expect((await call("get", "/api/payments/owed")).body.rows).toEqual([]);
    expect((await call("get", "/api/dashboard/overview")).body.orders.open).toBe(0);
    expect((await call("post", "/api/production/scan", owner, { barcodeValue: `${made.orderId}-1`, stage: "SEWING_CUTTING" })).body.message).toMatch(/cancelled/);
    expect((await call("post", `/api/orders/${made.orderId}/restore`, owner)).status).toBe(200);
    expect((await call("get", "/api/dashboard/overview")).body.orders.open).toBe(1);
  });

  it("keeps why a price changed, out of the manager's sight", async () => {
    const made = (await save({ fittingDate: "2027-01-05" })).body;
    expect(made.fittingDate).toMatch(/^2027-01-05/);
    await call("put", `/api/orders/${made.orderId}`, owner, { totalAgreedPrice: 5800, priceReason: "Extra embroidery" });
    const mine = (await call("get", `/api/orders/${made.orderId}`)).body;
    expect(mine.priceChanges.map((c) => [c.from, c.to, c.reason])).toEqual([[5000, 5800, "Extra embroidery"]]);
    expect((await call("get", `/api/orders/${made.orderId}`, manager)).body.priceChanges).toBeUndefined();
  });

  it("notes the customer's own cloth and what a garment is waiting for", async () => {
    const made = (await save({ items: [item({ ownFabric: true })] })).body;
    expect(made.items[0].ownFabric).toBe(true);
    const id = made.items[0]._id;
    expect((await call("patch", `/api/order-items/${id}/waiting`, manager, { note: "Shemma" })).status).toBe(200);
    const ov = (await call("get", "/api/dashboard/overview")).body;
    expect(ov.waiting.map((w) => w.waitingFor)).toEqual(["Shemma"]);
  });
});
