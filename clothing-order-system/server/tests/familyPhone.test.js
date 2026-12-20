import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth } from "./helpers.js";
import { seedClothingTypes } from "./fixtures.js";
import { prisma } from "../src/db/prisma.js";

describe("families sharing a phone", () => {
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
  const order = (name, phone, extra = {}) =>
    request(app)
      .post("/api/orders")
      .set(auth(owner.token))
      .send({ customerName: name, customerPhone: phone, requiredCompletionDate: "2027-01-10", items: [item(extra)] });

  it("keeps the customer's name and records who the garments are for", async () => {
    const first = await order("Almaz", "0911223344");
    expect(first.body.customerName).toBe("Almaz");
    const second = await order("Sara", "+251 911 22 33 44");
    expect(second.status).toBe(201);
    expect(second.body.customerName).toBe("Sara (Almaz)");
    expect(second.body.items[0].wearerName).toBe("Sara");
    expect(await prisma.customer.count()).toBe(1);
    expect((await prisma.customer.findFirst()).name).toBe("Almaz");
  });

  it("keeps the wearer through an edit that does not send it", async () => {
    await order("Almaz", "0911223344");
    const made = (await order("Sara", "0911223344")).body;
    const edit = await request(app)
      .put(`/api/orders/${made.orderId}`)
      .set(auth(owner.token))
      .send({ items: [item({ _id: made.items[0]._id, color: "Beige" })] });
    expect(edit.status).toBe(200);
    expect(edit.body.items[0].wearerName).toBe("Sara");
  });

  it("finds and refuses the same number written another way", async () => {
    await order("Almaz", "0911223344");
    const found = await request(app).get("/api/customers?q=%2B251911223344").set(auth(owner.token));
    expect([found.status, found.body.message || ""]).toEqual([200, ""]);
    expect(found.body.map((c) => c.name)).toEqual(["Almaz"]);
    const dup = await request(app).post("/api/customers").set(auth(owner.token)).send({ name: "Sara", phone: "251911223344" });
    expect(dup.status).toBe(409);
  });
});
