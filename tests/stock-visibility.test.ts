import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { app, closeDb, resetDb, SUPER_EMAIL, SUPER_PASSWORD, tokenFor } from "./helpers.js";

const JM = "manager.jashpur@grihapravesh.site", KM = "manager.kunkuri@grihapravesh.site";
const PW = "Staff-Temp-Pass-2026";

describe("stock list shows only the store's own items", () => {
  let sup = "", jm = "", km = "", jash = "", kunkuri = "", gp1 = "";
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  before(async () => {
    await resetDb();
    sup = await tokenFor(SUPER_EMAIL, SUPER_PASSWORD);
    jash = (await request(app).post("/api/stores").set(auth(sup)).send({ name: "Griha Pravesh Jashpur", code: "JASH1" })).body.store.id;
    kunkuri = (await request(app).post("/api/stores").set(auth(sup)).send({ name: "Griha Pravesh Kunkuri", code: "KUNK1" })).body.store.id;
    await request(app).post("/api/store-users").set(auth(sup)).send({ name: "Jashpur Manager", email: JM, role: "storeManager", storeId: jash, temporaryPassword: PW });
    await request(app).post("/api/store-users").set(auth(sup)).send({ name: "Kunkuri Manager", email: KM, role: "storeManager", storeId: kunkuri, temporaryPassword: PW });
    jm = await tokenFor(JM, PW);
    km = await tokenFor(KM, PW);
    const cat = (await request(app).post("/api/categories").set(auth(sup)).send({ name: "Floor Tiles" })).body.category.id;
    gp1 = (await request(app).post("/api/items").set(auth(sup)).send({
      sku: "GP-001", name: "Calacatta Gold", categoryId: cat, salePrice: 118, purchasePrice: 80,
      // Kunkuri is listed with a zero quantity and an alert level only: it must not get a stock row.
      openingStocks: [{ storeId: jash, quantity: 5, lowStockLevel: 1 }, { storeId: kunkuri, quantity: 0, lowStockLevel: 2 }],
    })).body.item.id;
  });
  after(closeDb);

  it("the store that received stock sees the item", async () => {
    const res = await request(app).get("/api/stock").set(auth(jm));
    assert.equal(res.body.items.length, 1);
  });

  it("the store with a zero entry does not see the item", async () => {
    const res = await request(app).get("/api/stock").set(auth(km));
    assert.equal(res.body.items.length, 0);
  });

  it("the superadmin can still see every item with includeAll", async () => {
    const res = await request(app).get(`/api/stock?storeId=${kunkuri}&includeAll=true`).set(auth(sup));
    assert.equal(res.body.items.length, 1);
    assert.equal(res.body.items[0].quantity, 0);
  });

  it("an item that sold out stays visible at that store, showing zero", async () => {
    const sale = await request(app).post("/api/invoices").set(auth(jm)).send({ paymentMode: "cash", lines: [{ itemId: gp1, quantity: 5 }] });
    assert.equal(sale.status, 201);
    const res = await request(app).get("/api/stock").set(auth(jm));
    assert.equal(res.body.items.length, 1);
    assert.equal(res.body.items[0].quantity, 0);
    assert.equal(res.body.items[0].isOutOfStock, true);
  });
});
