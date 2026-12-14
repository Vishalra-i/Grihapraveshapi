import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import mongoose from "mongoose";
import handler from "../api/index.js";
import { closeDb, resetDb, SUPER_EMAIL, SUPER_PASSWORD } from "./helpers.js";

// Simulates Vercel: the handler is called directly, with no startup connection made first.
describe("Vercel entry point", () => {
  after(async () => {
    await closeDb();
  });

  it("connects to the database on its own and serves requests", async () => {
    await resetDb();
    await mongoose.disconnect();
    const health = await request(handler as never).get("/api/health");
    assert.equal(health.status, 200);
    const login = await request(handler as never).post("/api/auth/login").send({ email: SUPER_EMAIL, password: SUPER_PASSWORD });
    assert.equal(login.status, 200);
    assert.equal(mongoose.connection.readyState, 1);
  });
});
