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
        requiredCompletionDate: "2027-01-10",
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
});
