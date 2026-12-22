import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import express from "express";
import request from "supertest";
import { connectTestDb, disconnectTestDb, clearDb, createUser, auth } from "./helpers.js";
import { prisma } from "../src/db/prisma.js";
import authRoutes from "../src/routes/auth.js";

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoutes);
  app.use((err, _req, res, _next) => {
    res.status(err.status || 500).json({ message: err.message || "Internal Server Error" });
  });
  return app;
}

describe("GET /api/auth/me", () => {
  let app;

  beforeAll(async () => {
    await connectTestDb();
    app = buildApp();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  beforeEach(async () => {
    await clearDb();
  });

  it("returns 401 without a token", async () => {
    const res = await request(app).get("/api/auth/me");
    expect(res.status).toBe(401);
  });

  it("returns the authenticated user for a valid token", async () => {
    const { user, token } = await createUser({
      email: "me@test.local",
      name: "Me",
      role: "admin"
    });
    const res = await request(app).get("/api/auth/me").set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      id: user.id,
      email: user.email,
      name: user.name,
      role: "admin"
    });
  });

  it("answers 503, not 401, when the database is out of reach", async () => {
    const { token } = await createUser({ email: "db@test.local", name: "Db", role: "admin" });
    const quiet = jest.spyOn(console, "error").mockImplementation(() => {});
    const down = jest.spyOn(prisma.user, "findUnique").mockRejectedValue(new Error("Can't reach database server"));
    const res = await request(app).get("/api/auth/me").set(auth(token));
    down.mockRestore();
    quiet.mockRestore();
    expect(res.status).toBe(503);
  });

  it("still answers 401 to a bad token", async () => {
    expect((await request(app).get("/api/auth/me").set(auth("nonsense"))).status).toBe(401);
  });
});
