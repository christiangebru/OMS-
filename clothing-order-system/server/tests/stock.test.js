import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth } from "./helpers.js";
import { seedClothingTypes } from "./fixtures.js";
import { prisma } from "../src/db/prisma.js";

const base = { fabricType: "Menen", color: "White", neckType: "oval", handType: "normal", size: "adult" };
const trouser = { ...base, clothingCode: "PANTS", clothingType: "Trouser", setChoice: "trouser" };
const shirt = { ...base, clothingCode: "SHIRT", clothingType: "Shirt", setChoice: "shirt" };

describe("ready-made stock", () => {
  let app;
  const tok = {};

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
    for (const role of ["owner", "manager", "reception"]) {
      tok[role] = (await createUser({ email: `${role}@test.local`, name: role, role })).token;
    }
  });

  const makeStock = (role, items) =>
    request(app)
      .post("/api/orders")
      .set(auth(tok[role]))
      .send({ forStock: true, requiredCompletionDate: "2027-02-01", depositPaid: 500, items });

  it("one piece per label, no customer, no money owed", async () => {
    const res = await makeStock("owner", [{ ...shirt, quantity: 3, unitPrice: 1800 }]);
    expect(res.status).toBe(201);
    expect(res.body.forStock).toBe(true);
    expect(res.body.totalAgreedPrice).toBe(0);
    expect(res.body.depositPaid).toBe(0);
    const pieces = res.body.items.filter((i) => i.itemKind !== "part");
    expect(pieces).toHaveLength(3);
    expect(new Set(pieces.map((p) => p.barcodeValue)).size).toBe(3);
    expect(pieces.every((p) => p.quantity === 1 && p.unitPrice === 1800)).toBe(true);

    // The stock record is not a customer, and owes nothing.
    expect(await prisma.customer.count({ where: { isStock: false } })).toBe(0);
    expect((await request(app).get("/api/payments/owed").set(auth(tok.owner))).body.rows).toHaveLength(0);
    const ov = (await request(app).get("/api/dashboard/overview").set(auth(tok.owner))).body;
    expect(ov.orders.open).toBe(0);

    // A second stock order uses the same stock record.
    await makeStock("owner", [{ ...trouser, quantity: 1, unitPrice: 900 }]);
    expect(await prisma.customer.count({ where: { isStock: true } })).toBe(1);
  });

  it("the one scanner tells a ready-made piece from a customer's garment", async () => {
    const res = await makeStock("owner", [{ ...trouser, quantity: 1, unitPrice: 2200 }]);
    const piece = res.body.items[0];
    const custom = await request(app)
      .post("/api/orders")
      .set(auth(tok.owner))
      .send({ customerName: "Almaz", customerPhone: "0911000111", requiredCompletionDate: "2027-02-01", totalAgreedPrice: 3000, items: [shirt] });

    const look = (role, code) =>
      request(app).get(`/api/production/lookup?barcodeValue=${encodeURIComponent(code)}`).set(auth(tok[role]));

    const r = (await look("reception", piece.barcodeValue)).body.scanDetails;
    expect(r.order.forStock).toBe(true);
    expect(r.item.unitPrice).toBe(2200);
    const c = (await look("reception", custom.body.items[0].barcodeValue)).body.scanDetails;
    expect(c.order.forStock).toBe(false);
    expect(c.customer.name).toBe("Almaz");
    // The manager sees what it is, but no price.
    const m = (await look("manager", piece.barcodeValue)).body.scanDetails;
    expect(m.order.forStock).toBe(true);
    expect(m.item.unitPrice).toBeUndefined();
  });

  it("a finished ready-made piece leaves production from the order label", async () => {
    const res = await makeStock("owner", [{ ...trouser, quantity: 2, unitPrice: 900 }]);
    const [a, b] = res.body.items;
    // Trousers are made by the outside maker: back from the maker = finished.
    await request(app).post(`/api/off-site/items/${a._id}/send`).set(auth(tok.owner)).send({ offSiteHandlerName: "Kassa" });
    await request(app).post(`/api/off-site/items/${a._id}/back`).set(auth(tok.owner)).send({});

    const send = (ids) =>
      request(app).post(`/api/payments/order/${encodeURIComponent(res.body.orderId)}/hand-over`).set(auth(tok.reception)).send({ itemIds: ids });
    expect((await send([b._id])).status).toBe(400); // not finished yet
    const ok = await send([a._id]);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ handedOver: 1, left: 1 });
  });

  it("owner and admin change a ready-made piece's price and specs; no one else, never a customer's garment", async () => {
    tok.admin = (await createUser({ email: "admin@test.local", name: "admin", role: "admin" })).token;
    const res = await makeStock("owner", [{ ...shirt, quantity: 1, unitPrice: 1800, measurements: { gender: "male", chest: 100 } }]);
    const piece = res.body.items[0];
    const patch = (role, body, id = piece._id) =>
      request(app).patch(`/api/order-items/${id}/ready-made`).set(auth(tok[role])).send(body);

    expect((await patch("reception", { unitPrice: 1 })).status).toBe(403);
    expect((await patch("manager", { color: "Red" })).status).toBe(403);

    const ok = await patch("owner", { unitPrice: 2100, color: "Blue", size: "kids", measurements: { chest: 96, waist: 80 } });
    expect(ok.status).toBe(200);
    expect(ok.body.item).toMatchObject({ unitPrice: 2100, color: "Blue", size: "kids" });
    expect(ok.body.item.measurements).toMatchObject({ gender: "male", chest: "96", waist: "80" });
    expect(ok.body.item.measurements).not.toHaveProperty("bust"); // only size fields it already has
    expect((await patch("owner", { measurements: { bust: 90 } })).body.item.measurements).not.toHaveProperty("bust");
    expect((await patch("admin", { unitPrice: 2000 })).body.item.unitPrice).toBe(2000);
    expect((await patch("owner", { size: "giant" })).status).toBe(400);

    const custom = await request(app)
      .post("/api/orders")
      .set(auth(tok.owner))
      .send({ customerName: "Almaz", customerPhone: "0911000111", requiredCompletionDate: "2027-02-01", items: [shirt] });
    expect((await patch("owner", { unitPrice: 5 }, custom.body.items[0]._id)).status).toBe(400);
  });

  it("ready-made batches get RMD numbers on the shared counter, a name, and scan by any form", async () => {
    const cust = await request(app)
      .post("/api/orders")
      .set(auth(tok.owner))
      .send({ customerName: "Almaz", customerPhone: "0911000111", requiredCompletionDate: "2027-02-01", items: [shirt] });
    expect(cust.body.orderId).toBe("ORD-1001");

    const auto = await makeStock("owner", [{ ...shirt, audience: "men", quantity: 3, unitPrice: 1800 }]);
    expect(auto.body.orderId).toBe("RMD-1002");
    expect(auto.body.barcodeValue).toBe("RMD-1002");
    expect(auto.body.batchName).toBe("3 × Shirt · Men · White");
    expect(auto.body.customer.name).toBe("3 × Shirt · Men · White");
    expect(auto.body.customer.phone).toBe("");
    const labels = auto.body.items.map((i) => i.labelBarcode || i.barcodeValue);
    expect(labels).toEqual(["RMD-1002-1", "RMD-1002-2", "RMD-1002-3"]);

    const named = await request(app)
      .post("/api/orders")
      .set(auth(tok.owner))
      .send({ forStock: true, batchName: "  Timket collection ", requiredCompletionDate: "2027-02-01", items: [{ ...trouser, quantity: 1 }] });
    expect(named.body).toMatchObject({ orderId: "RMD-1003", batchName: "Timket collection" });

    const next = await request(app)
      .post("/api/orders")
      .set(auth(tok.owner))
      .send({ customerName: "Sara", customerPhone: "0911000222", requiredCompletionDate: "2027-02-01", items: [shirt] });
    expect(next.body.orderId).toBe("ORD-1004");

    const look = (code) => request(app).get(`/api/production/lookup?barcodeValue=${encodeURIComponent(code)}`).set(auth(tok.owner));
    for (const code of ["RMD-1002-2", "rmd1002-2", "1002-2"]) {
      const r = await look(code);
      expect(r.status).toBe(200);
      expect(r.body.scanDetails.item._id).toBe(auto.body.items[1]._id);
      expect(r.body.scanDetails.customer.name).toBe("3 × Shirt · Men · White");
    }
    const whole = await look("RMD-1002");
    expect(whole.body.scanDetails.scanKind).toBe("order");
    expect(whole.body.scanDetails.order.orderId).toBe("RMD-1002");
    expect((await look("ORD-1001-1")).body.scanDetails.customer.name).toBe("Almaz");
  });
});
