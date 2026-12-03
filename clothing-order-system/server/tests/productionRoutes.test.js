import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth } from "./helpers.js";
import { seedClothingTypes, createStaff } from "./fixtures.js";
import { prisma } from "../src/db/prisma.js";

const base = { fabricType: "Wool", color: "White", neckType: "oval", handType: "normal", size: "adult" };

describe("real production routes", () => {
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
    token = (await createUser({ email: "m@test.local", name: "Manager", role: "manager" })).token;
  });

  const createOrder = (items, extra = {}) =>
    request(app)
      .post("/api/orders")
      .set(auth(token))
      .send({ customerName: "Almaz", customerPhone: "0911000111", requiredCompletionDate: "2027-01-15", items, ...extra });
  const lookup = (code) =>
    request(app).get("/api/production/lookup").query({ barcodeValue: code }).set(auth(token));
  const scan = (barcodeValue, stage, staffId) =>
    request(app).post("/api/production/scan").set(auth(token)).send({ barcodeValue, stage, staffId });

  it("full-embroidery dress: embroidery is in-house by default", async () => {
    const res = await createOrder([{ ...base, clothingCode: "WOMENS_DRESS", clothingType: "Dress · Emb" }]);
    expect(res.status).toBe(201);
    const l = await lookup(res.body.items[0].labelBarcode || res.body.items[0].barcodeValue);
    expect(l.body.scanDetails.timing.stageSequence).toEqual([
      "SEWING_CUTTING",
      "DESIGN",
      "EMBROIDERY",
      "FINAL_SEWING",
      "FINISHING",
      "SHOWROOM"
    ]);
    expect(l.body.scanDetails.production.offSiteStages).toEqual([]);
  });

  it("shirt keeps its neck and armhole measurements and sends them to the maker", async () => {
    const res = await createOrder([
      {
        ...base,
        clothingCode: "SHIRT",
        clothingType: "Shirt",
        setChoice: "shirt",
        measurements: { gender: "male", chest: "100", neck: "40", armhole: "46" }
      }
    ]);
    expect(res.status).toBe(201);
    const shirt = res.body.items.find((i) => i.itemKind !== "part");
    expect(shirt.measurements.neck).toBe("40");
    expect(shirt.measurements.armhole).toBe("46");
    await request(app).post(`/api/production/items/${shirt._id}/receive`).set(auth(token)).send({});
    const list = await request(app).get("/api/off-site").set(auth(token));
    expect(list.body.toSend[0].message).toContain("Chest 100 · Neck 40 · Armhole 46");
  });

  it("shirt: off-site cutting, in-house embroidery, off-site final sewing, in-house finishing", async () => {
    const res = await createOrder([{ ...base, clothingCode: "SHIRT", clothingType: "Shirt", setChoice: "shirt" }]);
    expect(res.status).toBe(201);
    const garment = res.body.items.find((i) => i.itemKind !== "part");
    const sent = await prisma.orderItem.findUnique({ where: { id: garment._id } });
    expect(sent.offSiteStages).toEqual(["SEWING_CUTTING", "FINAL_SEWING"]);
  });

  it("shirt with part labels: cut whole off-site, parts only for design and embroidery, sent whole for final sewing", async () => {
    const res = await createOrder(
      [{ ...base, clothingCode: "SHIRT", clothingType: "Shirt", setChoice: "shirt", selectedPartCodes: ["WR", "BD"] }],
      { partLabelMode: "all" }
    );
    expect(res.status).toBe(201);
    const shirt = res.body.items.find((i) => i.itemKind !== "part");
    const parts = res.body.items.filter((i) => i.itemKind === "part");
    expect(parts).toHaveLength(2);
    const offSite = () => request(app).get("/api/off-site").set(auth(token));
    const queue = async () => (await request(app).get("/api/production/queue?lite=1").set(auth(token))).body;

    // 1. Only the whole shirt goes out for cutting, with its design details.
    await request(app).post(`/api/production/items/${shirt._id}/receive`).set(auth(token)).send({});
    let list = await offSite();
    expect(list.body.toSend.map((r) => r.itemId)).toEqual([shirt._id]);
    expect(list.body.toSend[0].offSiteFor).toEqual(["SEWING_CUTTING"]);
    expect(list.body.toSend[0].message).toContain("Fabric: Wool · Colour: White · Neck style: oval · Sleeve style: normal");
    let q = await queue();
    expect(q.items.map((r) => r.itemId)).toEqual([shirt._id]); // parts not on the floor yet
    expect(q.items[0].boardStatus).toBe("to_send");

    // Its parts can't start before the shirt comes back.
    const worker = await createStaff({ name: "Emb", stages: ["DESIGN", "EMBROIDERY", "FINISHING"] });
    expect((await scan(parts[0].labelBarcode, "DESIGN", worker._id)).status).toBe(400);
    const early = await lookup(parts[0].labelBarcode);
    expect(early.body.scanDetails.production.move).toMatchObject({ kind: "none", waitsForWhole: ["SEWING_CUTTING"] });

    expect((await request(app).post(`/api/off-site/items/${shirt._id}/send`).set(auth(token)).send({ offSiteHandlerName: "Kebede" })).status).toBe(200);
    expect((await request(app).post(`/api/off-site/items/${shirt._id}/back`).set(auth(token)).send({})).status).toBe(200);

    // 2. Back in the shop: the parts do design and embroidery; the shirt waits.
    const waiting = await lookup(shirt.labelBarcode);
    expect(waiting.body.scanDetails.production.move.kind).toBe("parts");
    q = await queue();
    expect(q.items.filter((r) => r.parentItemId === shirt._id)).toHaveLength(2);
    for (const p of parts) {
      for (const st of ["DESIGN", "EMBROIDERY"]) {
        expect((await scan(p.labelBarcode, st, worker._id)).status).toBe(200);
        expect((await scan(p.labelBarcode, st, worker._id)).status).toBe(200);
      }
    }
    // A finished part is not sent off-site on its own.
    list = await offSite();
    expect(list.body.toSend.map((r) => r.itemId)).toEqual([shirt._id]);
    expect(list.body.toSend[0].offSiteFor).toEqual(["FINAL_SEWING"]);
    const partSend = await request(app).post(`/api/off-site/items/${parts[0]._id}/send`).set(auth(token)).send({});
    expect(partSend.status).toBe(400);

    // 3. The whole shirt goes out for final sewing; the parts go with it.
    expect((await request(app).post(`/api/off-site/items/${shirt._id}/send`).set(auth(token)).send({})).status).toBe(200);
    const joined = await prisma.orderItem.findMany({ where: { parentItemId: shirt._id } });
    expect(joined.every((p) => p.assembledAt)).toBe(true);
    expect((await request(app).post(`/api/off-site/items/${shirt._id}/back`).set(auth(token)).send({})).status).toBe(200);
    const after = await lookup(shirt.labelBarcode);
    expect(after.body.scanDetails.production.move).toMatchObject({ kind: "start", toStage: "FINISHING" });
  });

  it("upper-body-only dress: cut whole under its own label, then wrist and upper body get embroidery, lower body skips it", async () => {
    const res = await createOrder(
      [{ ...base, clothingCode: "DRESS", clothingType: "Dress · Plain", selectedPartCodes: ["WR", "UB", "LB"] }],
      { partLabelMode: "all" }
    );
    expect(res.status).toBe(201);
    const parts = res.body.items.filter((i) => i.itemKind === "part");
    expect(parts.map((p) => p.partCode).sort()).toEqual(["LB", "UB", "WR"]);
    const byCode = Object.fromEntries(parts.map((p) => [p.partCode, p]));
    const dress = res.body.items.find((i) => i.itemKind !== "part");
    const dressCode = dress.labelBarcode || dress.barcodeValue;

    const lb = await lookup(byCode.LB.labelBarcode);
    expect(lb.body.scanDetails.timing.stageSequence).not.toContain("EMBROIDERY");
    expect(lb.body.scanDetails.timing.stageSequence).not.toContain("DESIGN");
    expect(lb.body.scanDetails.timing.stageSequence).not.toContain("SEWING_CUTTING");
    const ub = await lookup(byCode.UB.labelBarcode);
    expect(ub.body.scanDetails.timing.stageSequence).toEqual(
      expect.arrayContaining(["DESIGN", "EMBROIDERY", "FINAL_SEWING"])
    );
    expect(ub.body.scanDetails.timing.stageSequence).not.toContain("SEWING_CUTTING");

    const worker = await createStaff({ name: "All", stages: ["SEWING_CUTTING", "DESIGN", "EMBROIDERY", "FINAL_SEWING"] });
    const wid = worker._id;
    const run = async (code, stages) => {
      for (const st of stages) {
        expect((await scan(code, st, wid)).status).toBe(200);
        expect((await scan(code, st, wid)).status).toBe(200);
      }
    };
    // The part labels can't be used before the dress is cut.
    expect((await scan(byCode.UB.labelBarcode, "DESIGN", wid)).status).toBe(400);
    const early = await lookup(byCode.UB.labelBarcode);
    expect(early.body.scanDetails.production.move).toMatchObject({ kind: "none", waitsForWhole: ["SEWING_CUTTING"] });

    // 1. The whole dress is cut under its own label.
    await run(dressCode, ["SEWING_CUTTING"]);
    expect((await lookup(dressCode)).body.scanDetails.production.move.kind).toBe("parts");
    // 2. The cut pieces carry the part labels: wrist and upper body embroidered.
    await run(byCode.WR.labelBarcode, ["DESIGN", "EMBROIDERY"]);
    await run(byCode.UB.labelBarcode, ["DESIGN", "EMBROIDERY"]);
    // 3. Final sewing joins them; the dress continues from there.
    const tryAssemble = await scan(dressCode, "FINAL_SEWING", wid);
    expect(tryAssemble.status).toBe(200);
    expect(tryAssemble.body.action).toBe("check_in");
    expect((await scan(dressCode, "FINAL_SEWING", wid)).status).toBe(200);
    const after = await lookup(dressCode);
    expect(after.body.scanDetails.timing.nextExpectedStage).toBe("FINISHING");

    // Who did each step stays on the record after the parts are joined.
    const plan = after.body.scanDetails.production.plan;
    expect(plan.find((s) => s.stage === "EMBROIDERY")).toMatchObject({ state: "done", staff: { name: "All" } });
    const states = after.body.scanDetails.production.stageStates;
    expect(states.find((s) => s.stage === "EMBROIDERY").doneBy).toBe("All");
    expect(states.find((s) => s.stage === "SEWING_CUTTING").doneBy).toBe("All");
  });

  describe("trouser made by an outside maker", () => {
    async function trouserOrder() {
      const res = await createOrder([
        {
          ...base,
          clothingCode: "PANTS",
          clothingType: "Trouser",
          setChoice: "trouser",
          measurements: { gender: "male", waist: "82", inseam: "104" }
        }
      ]);
      expect(res.status).toBe(201);
      return res.body;
    }

    it("can be ordered alone, keeps the trouser length, and is waiting to be sent", async () => {
      const order = await trouserOrder();
      const item = order.items[0];
      expect(item.measurements.inseam).toBe("104");
      expect(item.outsourced).toBe(true);
      expect(item.awaitingMaker).toBe(true);

      const list = await request(app).get("/api/off-site").set(auth(token));
      expect(list.status).toBe(200);
      expect(list.body.away).toHaveLength(0);
      expect(list.body.toSend).toHaveLength(1);
      const row = list.body.toSend[0];
      expect(row.code).toBe(`${order.orderId}-1`);
      expect(row.message).toContain(`${order.orderId}-1 · Almaz · Trouser`);
      expect(row.message).toContain("Waist 82");
      expect(row.message).toContain("Trouser length 104");
      // Neck and sleeve styles mean nothing on a trouser.
      expect(row.message).not.toMatch(/Neck style:|Sleeve style:/);
      expect(row.message).toContain(`Please write ${order.orderId}-1 on the garment.`);
    });

    it("send → away with the maker → back complete, order ready to pack", async () => {
      const order = await trouserOrder();
      const id = order.items[0]._id;

      const sent = await request(app)
        .post(`/api/off-site/items/${id}/send`)
        .set(auth(token))
        .send({ offSiteHandlerName: "Abebe", expectedReturnAt: "2027-01-10" });
      expect(sent.status).toBe(200);
      expect(sent.body.row.trip.handlerName).toBe("Abebe");

      const again = await request(app).post(`/api/off-site/items/${id}/send`).set(auth(token)).send({});
      expect(again.status).toBe(400);

      const list = await request(app).get("/api/off-site").set(auth(token));
      expect(list.body.toSend).toHaveLength(0);
      expect(list.body.away).toHaveLength(1);
      expect(list.body.away[0].trip.handlerName).toBe("Abebe");

      const back = await request(app).post(`/api/off-site/items/${id}/back`).set(auth(token)).send({});
      expect(back.status).toBe(200);
      expect(back.body.completed).toBe(true);
      expect(back.body.code).toBe(`${order.orderId}-1`);

      const reload = await request(app).get(`/api/orders/${order.orderId}`).set(auth(token));
      expect(reload.body.productionStatus).toBe("ready_to_pack");
      expect(reload.body.items[0].awaitingMaker).toBe(false);

      const notAway = await request(app).post(`/api/off-site/items/${id}/back`).set(auth(token)).send({});
      expect(notAway.status).toBe(400);
    });

    it("waits for the trouser before a shirt + trouser order can be packed", async () => {
      const res = await createOrder([
        { ...base, clothingCode: "SHIRT", clothingType: "Shirt", setChoice: "both" },
        { ...base, clothingCode: "PANTS", clothingType: "Trouser", setChoice: "both" }
      ]);
      expect(res.status).toBe(201);
      const trouser = res.body.items.find((i) => i.clothingType === "Trouser");
      expect(trouser.awaitingMaker).toBe(true);
      const shirt = res.body.items.find((i) => i.clothingType === "Shirt");
      expect(shirt.outsourced).toBe(false);
    });
  });

  describe("netela and fringe twisting (kuchet)", () => {
    const netela = (code, label) => ({ ...base, clothingCode: code, clothingType: label, setChoice: "netela" });

    it("embroidered netela: out for kuchet first, then design, embroidery and finishing in-house", async () => {
      const res = await createOrder([netela("NETELA", "Netela · Emb")]);
      expect(res.status).toBe(201);
      const item = res.body.items[0];
      expect(item.outsourced).toBe(false);
      const l = await lookup(item.labelBarcode || item.barcodeValue);
      expect(l.body.scanDetails.timing.stageSequence).toEqual(["FRINGE_TWISTING", "DESIGN", "EMBROIDERY", "FINISHING", "SHOWROOM"]);
      // Sent straight out: no "Received" step on its path.
      expect(l.body.scanDetails.production.move.kind).toBe("send");
      expect(l.body.scanDetails.production.stageStates.map((s) => s.stage)).toEqual([
        "FRINGE_TWISTING",
        "DESIGN",
        "EMBROIDERY",
        "FINISHING",
        "SHOWROOM"
      ]);

      const list = await request(app).get("/api/off-site").set(auth(token));
      expect(list.body.toSend).toHaveLength(1);
      expect(list.body.toSend[0].offSiteFor).toEqual(["FRINGE_TWISTING"]);
      expect(list.body.toSend[0].message).toContain("Work: Fringe twisting (kuchet)");
      expect(list.body.toSend[0].message).not.toContain("Sizes");
      const keep = await request(app)
        .post(`/api/production/items/${item._id}/off-site-route`)
        .set(auth(token))
        .send({ stage: "FRINGE_TWISTING", offSite: false });
      expect(keep.status).toBe(400);

      const id = item._id;
      expect((await request(app).post(`/api/off-site/items/${id}/send`).set(auth(token)).send({ offSiteHandlerName: "Tsehay" })).status).toBe(200);
      const back = await request(app).post(`/api/off-site/items/${id}/back`).set(auth(token)).send({});
      expect(back.status).toBe(200);
      expect(back.body.completed).toBeFalsy();

      const worker = await createStaff({ name: "Emb", stages: ["DESIGN", "EMBROIDERY", "FINISHING"] });
      for (const st of ["DESIGN", "EMBROIDERY", "FINISHING"]) {
        expect((await scan(item.labelBarcode, st, worker._id)).status).toBe(200);
        expect((await scan(item.labelBarcode, st, worker._id)).status).toBe(200);
      }
      const done = await lookup(item.labelBarcode);
      expect(done.body.scanDetails.timing.nextExpectedStage).toBe("SHOWROOM");
    });

    it("tilet netela without embroidery goes out for kuchet, then finishing in-house", async () => {
      const res = await createOrder([netela("NETELA_TILET", "Netela · Tilet")]);
      expect(res.status).toBe(201);
      const item = res.body.items[0];
      expect(item.outsourced).toBe(false);
      const l = await lookup(item.labelBarcode || item.barcodeValue);
      expect(l.body.scanDetails.timing.stageSequence).toEqual(["FRINGE_TWISTING", "FINISHING", "SHOWROOM"]);
      const list = await request(app).get("/api/off-site").set(auth(token));
      expect(list.body.toSend[0].message).toContain("Work: Fringe twisting (kuchet)");
      expect((await request(app).post(`/api/off-site/items/${item._id}/send`).set(auth(token)).send({})).status).toBe(200);
      expect((await request(app).post(`/api/off-site/items/${item._id}/back`).set(auth(token)).send({})).status).toBe(200);
      const after = await lookup(item.labelBarcode || item.barcodeValue);
      expect(after.body.scanDetails.production.move).toMatchObject({ toStage: "FINISHING" });
    });

    it("tilet with embroidery follows the embroidered route", async () => {
      const res = await createOrder([netela("NETELA_TILET_EMBROIDERED", "Netela · Tilet Emb")]);
      expect(res.status).toBe(201);
      const l = await lookup(res.body.items[0].labelBarcode);
      expect(l.body.scanDetails.timing.stageSequence).toEqual(["FRINGE_TWISTING", "DESIGN", "EMBROIDERY", "FINISHING", "SHOWROOM"]);
    });
  });

  describe("production board", () => {
    const queue = async () => (await request(app).get("/api/production/queue?lite=1").set(auth(token))).body;

    it("a garment made as parts waits for them, then appears at final sewing", async () => {
      const res = await createOrder(
        [{ ...base, clothingCode: "DRESS", clothingType: "Dress · Plain", selectedPartCodes: ["WR", "UB", "LB"] }],
        { partLabelMode: "all" }
      );
      const dress = res.body.items.find((i) => i.itemKind !== "part");
      const parts = res.body.items.filter((i) => i.itemKind === "part");
      let q = await queue();
      // Before cutting only the dress is on the floor (the part labels come later).
      expect(q.items.map((r) => r.itemId)).toEqual([dress._id]);

      const worker = await createStaff({ name: "All", stages: ["SEWING_CUTTING", "DESIGN", "EMBROIDERY", "FINAL_SEWING"] });
      const dressCode = dress.labelBarcode || dress.barcodeValue;
      await scan(dressCode, "SEWING_CUTTING", worker._id);
      await scan(dressCode, "SEWING_CUTTING", worker._id);
      q = await queue();
      let row = q.items.find((r) => r.itemId === dress._id);
      expect(row.boardStatus).toBe("waiting_parts");
      expect(row.parts).toMatchObject({ total: 3 });
      expect(q.summary.itemsWaitingForParts).toBe(1);

      for (const p of parts) {
        const stages = p.partCode === "LB" ? [] : ["DESIGN", "EMBROIDERY"];
        for (const st of stages) {
          await scan(p.labelBarcode, st, worker._id);
          await scan(p.labelBarcode, st, worker._id);
        }
      }
      q = await queue();
      row = q.items.find((r) => r.itemId === dress._id);
      // Final sewing was planned automatically (the only skilled worker).
      expect(row.boardStatus).toBe("received");
      expect(row.nextStage).toBe("FINAL_SEWING");
      expect(row.plan.find((s) => s.stage === "FINAL_SEWING")).toMatchObject({ state: "next", staff: { name: "All" } });
      expect(q.items.filter((r) => r.parentItemId === dress._id).every((r) => r.boardStatus === "ready_for_assembly")).toBe(true);
      expect(q.byStage.FINAL_SEWING.items.map((r) => r.itemId)).toEqual([dress._id]);
    });

    it("a garment whose next step is off-site is 'to send', not unassigned", async () => {
      await createOrder([{ ...base, clothingCode: "NETELA_TILET", clothingType: "Netela · Tilet", setChoice: "netela" }]);
      const q = await queue();
      expect(q.items[0].boardStatus).toBe("to_send");
      expect(q.summary.itemsToSend).toBe(1);
      expect(q.summary.itemsWaiting).toBe(0);
    });
  });

  describe("one-tap moves (scanner)", () => {
    const move = async (code) => (await lookup(code)).body.scanDetails.production.move;

    it("received → storage → give → done → next station, with the planned worker", async () => {
      const worker = await createStaff({ name: "Sara", stages: ["SEWING_CUTTING"] });
      const designer = await createStaff({ name: "Meron", stages: ["DESIGN"] });
      const res = await createOrder([{ ...base, clothingCode: "WOMENS_DRESS", clothingType: "Dress · Emb" }]);
      const item = res.body.items[0];
      const code = item.labelBarcode;

      // First scan: only "received", nothing about the next step.
      let m = await move(code);
      expect(m).toMatchObject({ kind: "receive", toStage: null, worker: null, needsWorker: false });

      const rec = await request(app).post(`/api/production/items/${item._id}/receive`).set(auth(token)).send({});
      expect(rec.status).toBe(200);
      expect(rec.body.scanDetails.production.move).toMatchObject({ kind: "start", toStage: "SEWING_CUTTING" });
      expect(rec.body.scanDetails.production.move.worker.name).toBe("Sara");
      const q = (await request(app).get("/api/production/queue?lite=1").set(auth(token))).body;
      expect(q.items[0].place).toBe("storage");

      expect((await scan(code, "SEWING_CUTTING", worker._id)).status).toBe(200);
      m = await move(code);
      expect(m).toMatchObject({ kind: "transfer", fromStage: "SEWING_CUTTING", toStage: "DESIGN", needsWorker: true });
      expect(m.worker.name).toBe("Meron");

      // Scan out of sewing: back with the manager, shown apart from fresh ones.
      expect((await scan(code, "SEWING_CUTTING", worker._id)).status).toBe(200);
      m = await move(code);
      expect(m).toMatchObject({ kind: "start", toStage: "DESIGN" });
      const qOut = (await request(app).get("/api/production/queue?lite=1").set(auth(token))).body;
      expect(qOut.items[0]).toMatchObject({ place: "ready", lastDone: "SEWING_CUTTING" });
      expect((await scan(code, "DESIGN", designer._id)).status).toBe(200);
      m = await move(code);
      expect(m).toMatchObject({ kind: "transfer", fromStage: "DESIGN", toStage: "EMBROIDERY" });
      const q2 = (await request(app).get("/api/production/queue?lite=1").set(auth(token))).body;
      expect(q2.items[0].place).toBe("DESIGN");
    });

    it("a garment past embroidery before Design existed is not sent back to design", async () => {
      const worker = await createStaff({ name: "All", stages: ["SEWING_CUTTING", "EMBROIDERY", "FINAL_SEWING"] });
      const res = await createOrder([{ ...base, clothingCode: "WOMENS_DRESS", clothingType: "Dress · Emb" }]);
      const item = res.body.items[0];
      const now = new Date();
      for (const stage of ["SEWING_CUTTING", "EMBROIDERY"]) {
        await prisma.stageCheckpoint.create({
          data: { orderItemId: item._id, stage, checkedInAt: now, checkedOutAt: now, checkedInByStaffId: worker._id }
        });
      }
      const l = await lookup(item.labelBarcode);
      expect(l.body.scanDetails.timing.nextExpectedStage).toBe("FINAL_SEWING");
      expect((await scan(item.labelBarcode, "FINAL_SEWING", worker._id)).status).toBe(200);
    });
  });


  describe("worker plan", () => {
    const plan = async (id) => (await request(app).get(`/api/production/plan/${id}`).set(auth(token))).body.steps;

    it("is filled automatically for every in-shop step when the order is created", async () => {
      await createStaff({ name: "Sara", stages: ["SEWING_CUTTING", "FINAL_SEWING"] });
      await createStaff({ name: "Meron", stages: ["DESIGN", "EMBROIDERY"] });
      await createStaff({ name: "Tigist", stages: ["FINISHING"] });
      const res = await createOrder([{ ...base, clothingCode: "WOMENS_DRESS", clothingType: "Dress · Emb" }]);
      const steps = await plan(res.body.items[0]._id);
      expect(steps.map((s) => [s.stage, s.staff?.name, s.state])).toEqual([
        ["SEWING_CUTTING", "Sara", "next"],
        ["DESIGN", "Meron", "later"],
        ["EMBROIDERY", "Meron", "later"],
        ["FINAL_SEWING", "Sara", "later"],
        ["FINISHING", "Tigist", "later"]
      ]);
    });

    it("the scanner uses the plan, and a manager change is used on the next scan", async () => {
      const sara = await createStaff({ name: "Sara", stages: ["SEWING_CUTTING"] });
      const abe = await createStaff({ name: "Abe", stages: ["SEWING_CUTTING"] });
      const res = await createOrder([{ ...base, clothingCode: "WOMENS_DRESS", clothingType: "Dress · Emb" }]);
      const item = res.body.items[0];
      const first = (await plan(item._id))[0].staff._id;
      const other = first === sara._id ? abe : sara;
      const changed = await request(app)
        .post("/api/production/plan")
        .set(auth(token))
        .send({ itemId: item._id, stage: "SEWING_CUTTING", staffId: other._id });
      expect(changed.status).toBe(200);
      expect(changed.body.steps[0].staff.name).toBe(other.name);
      await request(app).post(`/api/production/items/${item._id}/receive`).set(auth(token)).send({});
      const m = (await lookup(item.labelBarcode)).body.scanDetails.production.move;
      expect(m.worker.name).toBe(other.name);
      expect((await scan(item.labelBarcode, "SEWING_CUTTING", other._id)).status).toBe(200);
      const steps = await plan(item._id);
      expect(steps[0]).toMatchObject({ state: "now", staff: { name: other.name } });
    });

    it("a garment made in parts: early steps are planned on the parts, receiving one receives all", async () => {
      await createStaff({ name: "All", stages: ["SEWING_CUTTING", "DESIGN", "EMBROIDERY", "FINAL_SEWING", "FINISHING"] });
      const res = await createOrder(
        [{ ...base, clothingCode: "DRESS", clothingType: "Dress · Plain", selectedPartCodes: ["WR", "UB", "LB"] }],
        { partLabelMode: "all" }
      );
      const dress = res.body.items.find((i) => i.itemKind !== "part");
      const parts = res.body.items.filter((i) => i.itemKind === "part");
      const ub = parts.find((p) => p.partCode === "UB");
      const steps = await plan(ub._id);
      expect(steps.find((s) => s.stage === "EMBROIDERY").partCodes.sort()).toEqual(["UB", "WR"]);
      // Cut whole: sewing & cutting is the dress's own step.
      expect(steps.find((s) => s.stage === "SEWING_CUTTING").partCodes).toEqual([]);
      expect(steps.every((s) => s.staff?.name === "All")).toBe(true);
      const asg = await prisma.staffAssignment.findMany({ where: { orderItemId: dress._id, completedAt: null } });
      expect(asg.map((a) => a.stage)).toContain("SEWING_CUTTING");

      expect((await request(app).post(`/api/production/items/${dress._id}/receive`).set(auth(token)).send({})).status).toBe(200);
      const m = (await lookup(dress.labelBarcode || dress.barcodeValue)).body.scanDetails.production.move;
      expect(m).toMatchObject({ kind: "start", toStage: "SEWING_CUTTING", worker: { name: "All" } });
    });

    it("the belt goes through every step the dress does", async () => {
      const res = await createOrder([{ ...base, clothingCode: "BELT", clothingType: "Belt", setChoice: "belt" }]);
      const l = await lookup(res.body.items[0].labelBarcode || res.body.items[0].barcodeValue);
      expect(l.body.scanDetails.timing.stageSequence).toEqual([
        "SEWING_CUTTING",
        "DESIGN",
        "EMBROIDERY",
        "FINAL_SEWING",
        "FINISHING",
        "SHOWROOM"
      ]);
    });
  });

  describe("worker pile", () => {
    const queue = async () => (await request(app).get("/api/production/queue?lite=1").set(auth(token))).body;
    const dress = { ...base, clothingCode: "WOMENS_DRESS", clothingType: "Dress · Emb" };

    it("a busy worker can be given more; they wait in a pile and the most urgent starts next", async () => {
      const sara = await createStaff({ name: "Sara", stages: ["SEWING_CUTTING"] });
      const a = (await createOrder([dress], { requiredCompletionDate: "2027-03-01" })).body.items[0];
      const b = (await createOrder([dress], { requiredCompletionDate: "2027-02-01" })).body.items[0];
      const c = (await createOrder([dress], { requiredCompletionDate: "2027-01-20" })).body.items[0];
      for (const it of [a, b, c]) {
        expect((await scan(it.labelBarcode, "SEWING_CUTTING", sara._id)).status).toBe(200);
      }
      let rows = (await queue()).items;
      const row = (it) => rows.find((r) => r.itemId === it._id);
      expect(row(a)).toMatchObject({ started: true, pilePosition: null, place: "SEWING_CUTTING" });
      expect(row(c)).toMatchObject({ started: false, pilePosition: 1 });
      expect(row(b)).toMatchObject({ started: false, pilePosition: 2 });

      const m = (await lookup(c.labelBarcode)).body.scanDetails.production.move;
      expect(m.holder).toMatchObject({ name: "Sara", started: false, pilePosition: 1 });

      // Sara finishes A: C (due soonest) starts by itself.
      expect((await scan(a.labelBarcode, "SEWING_CUTTING", sara._id)).status).toBe(200);
      rows = (await queue()).items;
      expect(row(c)).toMatchObject({ started: true });
      expect(row(b)).toMatchObject({ started: false, pilePosition: 1 });

      // She picks B first instead: C goes back on the pile.
      expect((await request(app).post(`/api/production/items/${b._id}/start`).set(auth(token)).send({})).status).toBe(200);
      rows = (await queue()).items;
      expect(row(b)).toMatchObject({ started: true });
      expect(row(c)).toMatchObject({ started: false, pilePosition: 1 });
    });

    it("a part's last own step sends it back to the manager, not to final sewing", async () => {
      const w = await createStaff({ name: "All", stages: ["SEWING_CUTTING", "DESIGN", "EMBROIDERY", "FINAL_SEWING"] });
      const res = await createOrder(
        [{ ...base, clothingCode: "DRESS", clothingType: "Dress · Plain", selectedPartCodes: ["WR", "UB", "LB"] }],
        { partLabelMode: "all" }
      );
      const dress = res.body.items.find((i) => i.itemKind !== "part");
      const dressCode = dress.labelBarcode || dress.barcodeValue;
      expect((await scan(dressCode, "SEWING_CUTTING", w._id)).status).toBe(200);
      expect((await scan(dressCode, "SEWING_CUTTING", w._id)).status).toBe(200);
      const ub = res.body.items.find((i) => i.partCode === "UB");
      expect((await scan(ub.labelBarcode, "DESIGN", w._id)).status).toBe(200);
      expect((await scan(ub.labelBarcode, "DESIGN", w._id)).status).toBe(200);
      expect((await scan(ub.labelBarcode, "EMBROIDERY", w._id)).status).toBe(200);
      const m = (await lookup(ub.labelBarcode)).body.scanDetails.production.move;
      expect(m).toMatchObject({ kind: "transfer", fromStage: "EMBROIDERY", toStage: null, partDone: true, needsWorker: false });
      expect((await scan(ub.labelBarcode, "EMBROIDERY", w._id)).status).toBe(200);
      const after = (await lookup(ub.labelBarcode)).body.scanDetails.production.move;
      expect(after).toMatchObject({ kind: "none", partDone: true });
    });

    it("the scanner says when the next worker is busy and how big their pile is", async () => {
      const sara = await createStaff({ name: "Sara", stages: ["SEWING_CUTTING"] });
      const a = (await createOrder([dress])).body.items[0];
      const b = (await createOrder([dress])).body.items[0];
      await scan(a.labelBarcode, "SEWING_CUTTING", sara._id);
      await request(app).post(`/api/production/items/${b._id}/receive`).set(auth(token)).send({});
      const m = (await lookup(b.labelBarcode)).body.scanDetails.production.move;
      expect(m.worker).toMatchObject({ name: "Sara", busy: true, pile: 0 });
    });
  });
});
