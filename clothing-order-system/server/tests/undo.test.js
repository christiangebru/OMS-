import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth, prisma } from "./helpers.js";
import { seedClothingTypes, seedOrderWithItem } from "./fixtures.js";

describe("undo and delete", () => {
  let app, manager, owner;
  beforeAll(async () => {
    await connectTestDb();
    app = createTestApp();
  });
  afterAll(disconnectTestDb);
  beforeEach(async () => {
    await clearDb();
    await seedClothingTypes();
    manager = await createUser({ email: "m@test.local", name: "Manager", role: "manager" });
    owner = await createUser({ email: "o@test.local", name: "Owner", role: "owner" });
  });

  const scan = (item, staff, token = manager.token) =>
    request(app).post("/api/production/scan").set(auth(token)).send({ barcodeValue: item.barcodeValue, stage: "SEWING_CUTTING", staffId: String(staff._id) });
  const undo = (t, token = manager.token) => request(app).post(`/api/undo/${t}`).set(auth(token));
  const rows = async () => ({
    cps: await prisma.stageCheckpoint.findMany(),
    jobs: await prisma.staffAssignment.count(),
    order: (await prisma.order.findFirst()).productionStatus,
    pay: await prisma.payLine.count()
  });

  it("takes back a check-in and a check-out", async () => {
    const { item, staff } = await seedOrderWithItem({ clothingType: "thobe" });
    const start = await rows();

    const cin = await scan(item, staff);
    expect(cin.body.undo).toBeTruthy();
    expect((await undo(cin.body.undo)).status).toBe(200);
    expect(await rows()).toEqual(start);
    expect((await prisma.staff.findUnique({ where: { id: String(staff._id) } })).status).toBe("AVAILABLE");

    await scan(item, staff);
    const cout = await scan(item, staff);
    expect(cout.body.action).toBe("check_out");
    expect((await undo(cout.body.undo)).status).toBe(200);
    const open = (await rows()).cps.find((c) => c.stage === "SEWING_CUTTING");
    expect(open.checkedOutAt).toBeNull();
  });

  it("refuses once something else has changed, a second time, or for someone else", async () => {
    const { item, staff } = await seedOrderWithItem({ clothingType: "thobe" });
    const cin = await scan(item, staff);
    const other = await createUser({ email: "a@test.local", name: "Admin", role: "admin" });
    expect((await undo(cin.body.undo, other.token)).status).toBe(403);
    await scan(item, staff);
    expect((await undo(cin.body.undo)).status).toBe(409);
    expect((await undo("nothing")).status).toBe(410);
  });

  it("deletes only records with no history", async () => {
    const { item, staff } = await seedOrderWithItem({ clothingType: "thobe" });
    await scan(item, staff);
    const del = (path) => request(app).delete(path).set(auth(owner.token));
    const customer = (await prisma.order.findFirst()).customerId;
    expect((await del(`/api/customers/${customer}`)).status).toBe(409);
    expect((await del(`/api/staff/${staff._id}`)).status).toBe(409);
    const spare = await prisma.customer.create({ data: { name: "Twice", phone: "0900000000" } });
    expect((await del(`/api/customers/${spare.id}`)).status).toBe(204);
    expect((await del(`/api/users/${owner.user.id}`)).status).toBe(400);
    expect((await del(`/api/users/${manager.user.id}`)).status).toBe(204);
  });
});
