import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createTestApp, createUser, auth } from "./helpers.js";

describe("sign in by username and change login details", () => {
  let app, owner;
  beforeAll(async () => {
    await connectTestDb();
    app = createTestApp();
  });
  afterAll(disconnectTestDb);
  beforeEach(async () => {
    await clearDb();
    owner = await createUser({ email: "o@test.com", name: "Owner", role: "owner" });
  });

  const login = (body) => request(app).post("/api/auth/login").send({ password: "password123", ...body });
  const add = (body) =>
    request(app).post("/api/users").set(auth(owner.token)).send({ name: "Sara", role: "reception", password: "password123", ...body });

  it("signs in by username in any case, or by email", async () => {
    expect((await add({ email: "sara@test.com", username: "Sara.K" })).body.username).toBe("sara.k");
    expect((await login({ login: "SARA.K" })).status).toBe(200);
    expect((await login({ login: "sara@test.com" })).status).toBe(200);
    expect((await login({ email: "sara@test.com" })).status).toBe(200);
    expect((await login({ login: "nobody" })).status).toBe(401);
  });

  it("refuses a taken or badly formed username, and makes one when none is given", async () => {
    await add({ email: "sara@test.com", username: "sara" });
    expect((await add({ email: "other@test.com", username: "sara" })).status).toBe(409);
    expect((await add({ email: "other@test.com", username: "a b" })).status).toBe(400);
    expect((await add({ email: "sara@else.com" })).body.username).toBe("sara2");
  });

  it("lets an owner change someone's username, email and password", async () => {
    const { body } = await add({ email: "sara@test.com" });
    const res = await request(app)
      .patch(`/api/users/${body._id}`)
      .set(auth(owner.token))
      .send({ username: "desk", email: "desk@test.com", password: "newpassword1" });
    expect([res.body.username, res.body.email]).toEqual(["desk", "desk@test.com"]);
    expect((await login({ login: "desk", password: "newpassword1" })).status).toBe(200);
  });

  it("changes your own details only with the current password", async () => {
    const change = (body) => request(app).post("/api/auth/account").set(auth(owner.token)).send(body);
    expect((await change({ current: "wrong-one", username: "boss" })).status).toBe(400);
    const res = await change({ current: "password123", username: "boss", next: "newpassword1" });
    expect(res.body.user.username).toBe("boss");
    expect((await login({ login: "boss", password: "newpassword1" })).status).toBe(200);
  });
});
