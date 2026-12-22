import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import bcrypt from "bcryptjs";
import request from "supertest";
import { auth, clearDb, connectTestDb, createTestApp, createUser, disconnectTestDb, prisma } from "./helpers.js";

const app = createTestApp();
const PASSWORD = "a-long-password";
let user;
let token;

async function signIn() {
  const res = await request(app).post("/api/auth/login").send({ login: user.email, password: PASSWORD });
  return res.body.token;
}
const setUp = (code = "2580", bearer) => request(app).post("/api/auth/passcode").set(auth(bearer)).send({ code });
const enter = (body) => request(app).post("/api/auth/login/passcode").send(body);

describe("device passcode", () => {
  beforeAll(connectTestDb);
  afterAll(disconnectTestDb);
  beforeEach(async () => {
    await clearDb();
    ({ user, token } = await createUser({ email: "m@test.local", name: "Mimi", role: "manager" }));
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(PASSWORD, 4) } });
  });

  it("signs in on the device it was made on, and nowhere else", async () => {
    const made = await setUp("2580", await signIn());
    expect(made.status).toBe(201);
    const { device, secret } = made.body;
    const ok = await enter({ device, secret, code: "2580" });
    expect(ok.status).toBe(200);
    expect(ok.body.user.id).toBe(user.id);
    expect((await request(app).get("/api/auth/me").set(auth(ok.body.token))).status).toBe(200);
    expect((await enter({ device, secret: "x".repeat(64), code: "2580" })).status).toBe(410);
    expect((await enter({ device, code: "2580" })).status).toBe(410);
    // Someone without the secret cannot use up the owner's tries.
    expect((await prisma.devicePasscode.findFirst()).fails).toBe(0);
    const row = await prisma.devicePasscode.findFirst();
    expect(JSON.stringify(row)).not.toContain(secret);
  });

  it("is removed after five wrong codes in a row, even sent all at once", async () => {
    const { device, secret } = (await setUp("2580", await signIn())).body;
    expect((await enter({ device, secret, code: "1111" })).body.message).toMatch(/4 tries left/);
    expect((await enter({ device, secret, code: "2580" })).status).toBe(200);
    const tries = await Promise.all(Array.from({ length: 12 }, (_, i) => enter({ device, secret, code: `30${10 + i}` })));
    expect(tries.every((r) => r.status === 401 || r.status === 410)).toBe(true);
    expect(tries.filter((r) => r.status === 401).length).toBeLessThan(5);
    expect((await enter({ device, secret, code: "2580" })).status).toBe(410);
    expect(await prisma.devicePasscode.count()).toBe(0);
  });

  it("asks for the password when the session is not fresh from one", async () => {
    // A session made by passcode (or an old one) cannot make more passcodes by itself.
    const refused = await setUp("2580", token);
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe("need_password");
    const wrong = await request(app).post("/api/auth/passcode").set(auth(token)).send({ code: "2580", password: "nope" });
    expect(wrong.status).toBe(400);
    const right = await request(app).post("/api/auth/passcode").set(auth(token)).send({ code: "2580", password: PASSWORD });
    expect(right.status).toBe(201);
    expect((await request(app).post("/api/auth/passcode").send({ code: "2580" })).status).toBe(401);
  });

  it("refuses codes that are easy to guess or not 4 digits", async () => {
    const t = await signIn();
    for (const code of ["0000", "1234", "4321", "12", "abcd", 2580]) expect((await setUp(code, t)).status).toBe(400);
  });

  it("stops working when the password changes, the login is switched off, or it is removed", async () => {
    const t = await signIn();
    const first = (await setUp("2580", t)).body;
    await request(app).post("/api/auth/account").set(auth(t)).send({ current: PASSWORD, next: "another-password" }).expect(200);
    expect((await enter({ ...first, code: "2580" })).status).toBe(410);

    const { token: owner } = await createUser({ email: "o@test.local", name: "Olu", role: "owner" });
    const second = (await setUp("2580", t)).body;
    await request(app).patch(`/api/users/${user.id}`).set(auth(owner)).send({ active: false }).expect(200);
    expect((await enter({ ...second, code: "2580" })).status).toBe(410);
    await request(app).patch(`/api/users/${user.id}`).set(auth(owner)).send({ active: true }).expect(200);
    expect((await enter({ ...second, code: "2580" })).status).toBe(410);

    const third = (await setUp("2580", t)).body;
    await request(app).post("/api/auth/passcode/remove").send(third).expect(204);
    expect((await enter({ ...third, code: "2580" })).status).toBe(410);
  });
});
