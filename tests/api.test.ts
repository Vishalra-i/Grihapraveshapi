import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../src/app.js";
import { app, closeDb, resetDb, signIn, SUPER_EMAIL, SUPER_PASSWORD, tokenFor } from "./helpers.js";
import { AuditLog } from "../src/models/AuditLog.js";

const MANAGER_EMAIL = "manager.jashpur@grihapravesh.site";
const MANAGER_TEMP = "Manager-Temp-Pass-2026";
const MANAGER_NEW = "Manager-New-Pass-2026";
const ASSOCIATE_EMAIL = "assoc.jashpur@grihapravesh.site";
const ASSOCIATE_TEMP = "Assoc-Temp-Pass-2026";
const OTHER_MANAGER_EMAIL = "manager.raipur@grihapravesh.site";
const OTHER_MANAGER_TEMP = "Other-Manager-Pass-2026";
describe("Griha API: Phase 1 foundation", () => {
  let superToken = "";
  let managerToken = "";
  let associateToken = "";
  let jashpurId = "";
  let raipurId = "";
  let associateId = "";
  let otherManagerId = "";

  before(async () => {
    await resetDb();
    superToken = await tokenFor(SUPER_EMAIL, SUPER_PASSWORD);
  });
  after(closeDb);

  it("health check responds", async () => {
    const res = await request(app).get("/api/health");
    assert.equal(res.status, 200);
    assert.equal(res.body.status, "ok");
  });

  it("unknown routes return JSON 404", async () => {
    const res = await request(app).get("/api/nope");
    assert.equal(res.status, 404);
    assert.match(res.body.error, /Route not found/);
  });

  it("wrong password and unknown email return the same generic message", async () => {
    const wrong = await signIn(SUPER_EMAIL, "not-the-password-123");
    const unknown = await signIn("nobody@example.com", "not-the-password-123");
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.error, unknown.body.error);
    assert.equal(wrong.body.token, undefined);
  });

  it("superadmin signs in and /me shows the role and no store", async () => {
    const res = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${superToken}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.user.role, "superadmin");
    assert.equal(res.body.store, null);
    assert.equal(res.body.user.passwordHash, undefined);
  });

  it("requests without a valid token are refused", async () => {
    assert.equal((await request(app).get("/api/stores")).status, 401);
    assert.equal((await request(app).get("/api/stores").set("Authorization", "Bearer abc.def.ghi")).status, 401);
  });

  it("superadmin creates a store with GST disabled by default", async () => {
    const res = await request(app).post("/api/stores").set("Authorization", `Bearer ${superToken}`)
      .send({ name: "Griha Pravesh Jashpur", code: "jash1", address: "Purani Toli, Jashpur Nagar", phone: "+91 6261706968" });
    assert.equal(res.status, 201);
    assert.equal(res.body.store.code, "JASH1");
    assert.equal(res.body.store.gstEnabled, false);
    jashpurId = res.body.store.id;
  });

  it("duplicate store code is refused with 409", async () => {
    const res = await request(app).post("/api/stores").set("Authorization", `Bearer ${superToken}`)
      .send({ name: "Another", code: "JASH1" });
    assert.equal(res.status, 409);
  });

  it("invalid store code is refused with field details", async () => {
    const res = await request(app).post("/api/stores").set("Authorization", `Bearer ${superToken}`)
      .send({ name: "Bad Code Store", code: "jash 1" });
    assert.equal(res.status, 422);
    assert.ok(res.body.details.code);
  });

  it("GST cannot be enabled without GSTIN and state code", async () => {
    const res = await request(app).patch(`/api/stores/${jashpurId}`).set("Authorization", `Bearer ${superToken}`)
      .send({ gstEnabled: true });
    assert.equal(res.status, 422);
    assert.ok(res.body.details.gstin.length > 0);
  });

  it("superadmin enables GST with a valid GSTIN and state code", async () => {
    const res = await request(app).patch(`/api/stores/${jashpurId}`).set("Authorization", `Bearer ${superToken}`)
      .send({ gstEnabled: true, gstin: "22aaaaa0000a1z5", stateCode: "22" });
    assert.equal(res.status, 200);
    assert.equal(res.body.store.gstEnabled, true);
    assert.equal(res.body.store.gstin, "22AAAAA0000A1Z5");
  });

  it("superadmin creates a second store", async () => {
    const res = await request(app).post("/api/stores").set("Authorization", `Bearer ${superToken}`)
      .send({ name: "Griha Pravesh Raipur", code: "RAI1" });
    assert.equal(res.status, 201);
    raipurId = res.body.store.id;
  });

  it("superadmin creates a store manager for Jashpur", async () => {
    const res = await request(app).post("/api/store-users").set("Authorization", `Bearer ${superToken}`)
      .send({ name: "Jashpur Manager", email: MANAGER_EMAIL, role: "storeManager", storeId: jashpurId, temporaryPassword: MANAGER_TEMP });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.storeId, jashpurId);
    assert.equal(res.body.user.mustChangePassword, true);
    assert.equal(res.body.user.passwordHash, undefined);
  });

  it("superadmin creates a store manager for Raipur", async () => {
    const res = await request(app).post("/api/store-users").set("Authorization", `Bearer ${superToken}`)
      .send({ name: "Raipur Manager", email: OTHER_MANAGER_EMAIL, role: "storeManager", storeId: raipurId, temporaryPassword: OTHER_MANAGER_TEMP });
    assert.equal(res.status, 201);
    otherManagerId = res.body.user.id;
  });

  it("store manager signs in and sees their store, not all stores", async () => {
    managerToken = await tokenFor(MANAGER_EMAIL, MANAGER_TEMP);
    const me = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${managerToken}`);
    assert.equal(me.body.store.code, "JASH1");
    assert.equal((await request(app).get("/api/stores").set("Authorization", `Bearer ${managerToken}`)).status, 403);
  });

  it("store manager cannot read another store, but can read their own", async () => {
    assert.equal((await request(app).get(`/api/stores/${raipurId}`).set("Authorization", `Bearer ${managerToken}`)).status, 403);
    assert.equal((await request(app).get(`/api/stores/${jashpurId}`).set("Authorization", `Bearer ${managerToken}`)).status, 200);
  });

  it("store manager cannot change store GST or status", async () => {
    const res = await request(app).patch(`/api/stores/${jashpurId}`).set("Authorization", `Bearer ${managerToken}`)
      .send({ gstEnabled: false });
    assert.equal(res.status, 403);
  });

  it("store manager adds an associate to their own store, ignoring any other storeId sent", async () => {
    const res = await request(app).post("/api/store-users").set("Authorization", `Bearer ${managerToken}`)
      .send({ name: "Jashpur Associate", email: ASSOCIATE_EMAIL, role: "associate", storeId: raipurId, temporaryPassword: ASSOCIATE_TEMP });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.storeId, jashpurId);
    associateId = res.body.user.id;
  });

  it("store manager cannot create another store manager", async () => {
    const res = await request(app).post("/api/store-users").set("Authorization", `Bearer ${managerToken}`)
      .send({ name: "Sneaky", email: "sneaky@grihapravesh.site", role: "storeManager", temporaryPassword: "Sneaky-Pass-2026" });
    assert.equal(res.status, 403);
  });

  it("store manager user list contains only their store's users, with no password data", async () => {
    const res = await request(app).get("/api/store-users").set("Authorization", `Bearer ${managerToken}`);
    assert.equal(res.status, 200);
    assert.ok(res.body.users.length >= 2);
    assert.ok(res.body.users.every((u: { storeId: string }) => u.storeId === jashpurId));
    assert.ok(!JSON.stringify(res.body).includes("passwordHash"));
    assert.ok(!res.body.users.some((u: { email: string }) => u.email === OTHER_MANAGER_EMAIL));
  });

  it("store manager cannot list another store's users by asking for it", async () => {
    const res = await request(app).get(`/api/store-users?storeId=${raipurId}`).set("Authorization", `Bearer ${managerToken}`);
    assert.equal(res.status, 403);
  });

  it("superadmin lists any store's users", async () => {
    const res = await request(app).get(`/api/store-users?storeId=${raipurId}`).set("Authorization", `Bearer ${superToken}`);
    assert.equal(res.status, 200);
    assert.ok(res.body.users.every((u: { storeId: string }) => u.storeId === raipurId));
  });

  it("associate signs in, reads their own store, and is refused everywhere else", async () => {
    associateToken = await tokenFor(ASSOCIATE_EMAIL, ASSOCIATE_TEMP);
    assert.equal((await request(app).get(`/api/stores/${jashpurId}`).set("Authorization", `Bearer ${associateToken}`)).status, 200);
    assert.equal((await request(app).get(`/api/stores/${raipurId}`).set("Authorization", `Bearer ${associateToken}`)).status, 403);
    assert.equal((await request(app).get("/api/store-users").set("Authorization", `Bearer ${associateToken}`)).status, 403);
    assert.equal((await request(app).post("/api/store-users").set("Authorization", `Bearer ${associateToken}`)
      .send({ name: "X Y", email: "x@grihapravesh.site", role: "associate", temporaryPassword: "Xxxxxxxxxxxx1" })).status, 403);
  });

  it("store manager cannot edit a user from another store (reported as not found)", async () => {
    const res = await request(app).patch(`/api/store-users/${otherManagerId}`).set("Authorization", `Bearer ${managerToken}`)
      .send({ isActive: false });
    assert.equal(res.status, 404);
  });

  it("store manager cannot promote an associate to store manager", async () => {
    const res = await request(app).patch(`/api/store-users/${associateId}`).set("Authorization", `Bearer ${managerToken}`)
      .send({ role: "storeManager" });
    assert.equal(res.status, 403);
  });

  it("store manager cannot deactivate their own account", async () => {
    const me = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${managerToken}`);
    const res = await request(app).patch(`/api/store-users/${me.body.user.id}`).set("Authorization", `Bearer ${managerToken}`)
      .send({ isActive: false });
    assert.equal(res.status, 422);
  });

  it("deactivating an associate ends their access immediately", async () => {
    const res = await request(app).patch(`/api/store-users/${associateId}`).set("Authorization", `Bearer ${managerToken}`)
      .send({ isActive: false });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.isActive, false);
    assert.equal((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${associateToken}`)).status, 401);
    assert.equal((await signIn(ASSOCIATE_EMAIL, ASSOCIATE_TEMP)).status, 401);
  });

  it("store manager changes their own password, which ends the old session", async () => {
    const res = await request(app).post("/api/auth/change-password").set("Authorization", `Bearer ${managerToken}`)
      .send({ currentPassword: MANAGER_TEMP, newPassword: MANAGER_NEW });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.mustChangePassword, false);
    assert.equal((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${managerToken}`)).status, 401);
    managerToken = res.body.token;
    assert.equal((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${managerToken}`)).status, 200);
  });

  it("password change refuses a wrong current password", async () => {
    const res = await request(app).post("/api/auth/change-password").set("Authorization", `Bearer ${managerToken}`)
      .send({ currentPassword: "wrong-current-pass", newPassword: "Another-New-Pass-2026" });
    assert.equal(res.status, 422);
  });

  it("superadmin deactivates a store: its staff cannot sign in or keep working", async () => {
    const res = await request(app).patch(`/api/stores/${jashpurId}`).set("Authorization", `Bearer ${superToken}`)
      .send({ status: "inactive" });
    assert.equal(res.status, 200);
    assert.equal((await signIn(MANAGER_EMAIL, MANAGER_NEW)).status, 403);
    assert.equal((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${managerToken}`)).status, 403);
  });

  it("superadmin reactivates the store and staff can sign in again", async () => {
    await request(app).patch(`/api/stores/${jashpurId}`).set("Authorization", `Bearer ${superToken}`).send({ status: "active" });
    assert.equal((await signIn(MANAGER_EMAIL, MANAGER_NEW)).status, 200);
  });

  it("superadmin sees every store", async () => {
    const res = await request(app).get("/api/stores").set("Authorization", `Bearer ${superToken}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.stores.length, 2);
  });

  it("every admin change is written to the audit log, without passwords", async () => {
    const actions = (await AuditLog.find().lean()).map((entry) => entry.action);
    for (const expected of ["login", "store_created", "gst_setting_changed", "user_created", "user_updated", "password_changed", "login_failed"]) {
      assert.ok(actions.includes(expected), `missing audit entry: ${expected}`);
    }
    const dump = JSON.stringify(await AuditLog.find().lean());
    assert.ok(!dump.includes(MANAGER_NEW) && !dump.includes(SUPER_PASSWORD) && !dump.includes(ASSOCIATE_TEMP));
  });

  it("CORS does not allow unlisted browser origins", async () => {
    const res = await request(app).get("/api/health").set("Origin", "https://evil.example.com");
    assert.equal(res.headers["access-control-allow-origin"], undefined);
    const ok = await request(app).get("/api/health").set("Origin", "https://admin.grihapravesh.site");
    assert.equal(ok.headers["access-control-allow-origin"], "https://admin.grihapravesh.site");
  });

  it("login is rate limited", async () => {
    const limited = createApp({ loginLimit: 3 });
    let last = 0;
    for (let i = 0; i < 4; i++) {
      last = (await request(limited).post("/api/auth/login").send({ email: "x@example.com", password: "wrong-password-here" })).status;
    }
    assert.equal(last, 429);
  });
});
