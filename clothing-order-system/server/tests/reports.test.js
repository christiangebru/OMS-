import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth } from "./helpers.js";
import { seedClothingTypes } from "./fixtures.js";

describe("reports and own password", () => {
  let app, owner, manager, reception;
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
    reception = await createUser({ email: "r@test.com", name: "Desk", role: "reception" });
  });

  const get = (who) => request(app).get("/api/reports?from=2000-01-01&to=2100-01-01").set(auth(who.token));

  it("shows money to the owner only, and nothing to the front desk", async () => {
    await request(app)
      .post("/api/orders")
      .set(auth(owner.token))
      .send({
        customerName: "Almaz",
        customerPhone: "0911223344",
        requiredCompletionDate: "2099-01-10",
        totalAgreedPrice: 5000,
        depositPaid: 2000,
        items: [{ clothingCode: "DRESS", clothingType: "dress", fabricType: "Wool", color: "White", neckType: "oval", handType: "normal", size: "adult", quantity: 2 }]
      });
    const mine = (await get(owner)).body;
    expect([mine.orders.taken, mine.orders.garments, mine.money.received, mine.money.owedNow]).toEqual([1, 2, 2000, 3000]);
    const theirs = (await get(manager)).body;
    expect(theirs.money).toBeUndefined();
    expect(theirs.customers.top).toEqual([{ name: "Almaz", orders: 1 }]);
    expect((await get(reception)).status).toBe(403);
  });

  it("adds up garments, sizes, cloth and time steps", async () => {
    const item = { fabricType: "Wool", color: "White", neckType: "oval", handType: "normal", size: "adult" };
    const order = (items, extra = {}) =>
      request(app)
        .post("/api/orders")
        .set(auth(owner.token))
        .send({ customerName: "Almaz", customerPhone: "0911223344", requiredCompletionDate: "2099-01-10", items, ...extra });
    const first = await order([
      { ...item, clothingCode: "DRESS", clothingType: "Dress · Plain", audience: "women", quantity: 2, unitPrice: 4000, measurements: { gender: "female", breast: 90, waist: 75, height: 140 } },
      { ...item, clothingCode: "NETELA_TILET", clothingType: "Netela · Tilet", itemKind: "accessory", quantity: 1 },
      { ...item, clothingCode: "BELT", clothingType: "Belt", itemKind: "accessory", quantity: 1 }
    ]);
    expect(first.status).toBe(201);
    const second = await order([
      { ...item, color: "white", clothingCode: "SHIRT", clothingType: "Shirt", audience: "men", quantity: 1, fabricSize: "L" },
      { ...item, clothingCode: "SHIRT", clothingType: "Shirt", audience: "men", quantity: 1 },
      { ...item, clothingCode: "SHIRT", clothingType: "Shirt", audience: "men", quantity: 1, fabricSize: "S", ownFabric: true },
      { ...item, clothingCode: "SHIRT", clothingType: "Shirt", audience: "men", quantity: 1, fabricSize: "custom", fabricMeters: 2.6 },
      { ...item, clothingCode: "PANTS", clothingType: "Trouser", audience: "men", quantity: 1 }
    ]);
    expect(second.status).toBe(201);

    const r = (await get(owner)).body;
    expect(r.orders.garments).toBe(7);
    expect([r.garments.total, r.garments.dress, r.garments.shirt, r.garments.trouser]).toEqual([7, 2, 4, 1]);
    expect(r.garments.byColor).toEqual([{ name: "White", value: 7 }]);
    const dress = r.garments.sizes.find((s) => s.chart === "womens_dress");
    expect(dress.sizes.filter((s) => s.value)).toEqual([{ size: "M", value: 2 }]);
    expect(dress.ranges[0]).toEqual({ key: "breast", from: 90, middle: 90, to: 90, measured: 2 });
    // Two M dresses (3.25 m + 2.75 m geber), a belt (0.2 m) and one L shirt (2 m), and a big one (2.6 m).
    expect(r.fabric).toMatchObject({ meters: 11.3, lining: 5.5, unknown: 1, own: 1, bought: [] });
    expect(r.fabric.byFabric).toEqual([{ name: "Wool", meters: 11.3, pieces: 5 }]);
    expect(r.money.averagePrice).toEqual([{ name: "Dress · Plain", pieces: 2, value: 4000 }]);
    expect(r.trend.points.reduce((n, p) => n + p.garments, 0)).toBe(7);
    expect(r.before.garments).toBe(0);
    expect((await get(manager)).body.trend.points[0].received).toBeUndefined();
  });

  it("cuts a period into days, weeks or months, and refuses dates the wrong way round", async () => {
    const steps = async (from, to) => (await request(app).get(`/api/reports?from=${from}&to=${to}`).set(auth(owner.token))).body.trend;
    expect((await steps("2026-12-01", "2026-12-31")).points).toHaveLength(31);
    expect((await steps("2026-10-01", "2026-12-31")).by).toBe("week");
    const year = await steps("2026-01-15", "2026-12-27");
    expect([year.by, year.points.length, year.points[1].at]).toEqual(["month", 12, "2026-02-01"]);
    expect((await request(app).get("/api/reports?from=2026-12-31&to=2026-12-01").set(auth(owner.token))).status).toBe(400);
  });
});
