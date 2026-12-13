import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import mongoose from "mongoose";
import { app, closeDb, resetDb, signIn, SUPER_EMAIL, SUPER_PASSWORD, tokenFor } from "./helpers.js";
import { AuditLog } from "../src/models/AuditLog.js";
import { Stock } from "../src/models/Stock.js";
import { StockLedger } from "../src/models/StockLedger.js";

const MGR_EMAIL = "manager.jashpur@grihapravesh.site";
const MGR_TEMP = "Manager-Temp-Pass-2026";
const ASSOC_EMAIL = "assoc.jashpur@grihapravesh.site";
const ASSOC_TEMP = "Assoc-Temp-Pass-2026";

describe("Griha API: Phase 2 inventory and transfers", () => {
  let sup = "", mgr = "", assoc = "";
  let jashId = "", raiId = "", categoryId = "", item1 = "", item2 = "", item3 = "";
  let tr1 = "", tr2 = "", tr3 = "", tr4 = "";

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const stockRow = (rows: any[], sku: string) => rows.find((r) => r.sku === sku);

  before(async () => {
    await resetDb();
    sup = await tokenFor(SUPER_EMAIL, SUPER_PASSWORD);
    const jash = await request(app).post("/api/stores").set(auth(sup)).send({ name: "Griha Pravesh Jashpur", code: "JASH1" });
    const rai = await request(app).post("/api/stores").set(auth(sup)).send({ name: "Griha Pravesh Raipur", code: "RAI1" });
    jashId = jash.body.store.id;
    raiId = rai.body.store.id;
    await request(app).post("/api/store-users").set(auth(sup))
      .send({ name: "Jashpur Manager", email: MGR_EMAIL, role: "storeManager", storeId: jashId, temporaryPassword: MGR_TEMP });
    await request(app).post("/api/store-users").set(auth(sup))
      .send({ name: "Jashpur Associate", email: ASSOC_EMAIL, role: "associate", storeId: jashId, temporaryPassword: ASSOC_TEMP });
    mgr = await tokenFor(MGR_EMAIL, MGR_TEMP);
    assoc = await tokenFor(ASSOC_EMAIL, ASSOC_TEMP);
  });
  after(closeDb);

  // ---------- Categories and items ----------

  it("store manager cannot create categories", async () => {
    const res = await request(app).post("/api/categories").set(auth(mgr)).send({ name: "Wall Tiles" });
    assert.equal(res.status, 403);
  });

  it("superadmin creates a category; staff can read categories", async () => {
    const res = await request(app).post("/api/categories").set(auth(sup)).send({ name: "Floor Tiles", sortOrder: 1 });
    assert.equal(res.status, 201);
    assert.equal(res.body.category.slug, "floor-tiles");
    categoryId = res.body.category.id;
    const list = await request(app).get("/api/categories").set(auth(assoc));
    assert.equal(list.status, 200);
    assert.equal(list.body.categories.length, 1);
  });

  it("duplicate category name is refused", async () => {
    const res = await request(app).post("/api/categories").set(auth(sup)).send({ name: "floor tiles" });
    assert.equal(res.status, 409);
  });

  it("superadmin creates an item with default unit box and opening stock in two stores", async () => {
    const res = await request(app).post("/api/items").set(auth(sup)).send({
      sku: "gp-001", name: "Calacatta Gold 600x600", categoryId, salePrice: 45, purchasePrice: 30,
      openingStocks: [
        { storeId: jashId, quantity: 20, lowStockLevel: 5 },
        { storeId: raiId, quantity: 5, lowStockLevel: 2 },
      ],
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.item.sku, "GP-001");
    assert.equal(res.body.item.unit, "box");
    assert.equal(res.body.item.category, "Floor Tiles");
    item1 = res.body.item.id;
  });

  it("item SKU, GST rate and store list are validated", async () => {
    const dup = await request(app).post("/api/items").set(auth(sup)).send({ sku: "GP-001", name: "Copy", categoryId, salePrice: 1, purchasePrice: 1 });
    assert.equal(dup.status, 409);
    const badSku = await request(app).post("/api/items").set(auth(sup)).send({ sku: "bad sku!", name: "Bad", categoryId, salePrice: 1, purchasePrice: 1 });
    assert.equal(badSku.status, 422);
    const badGst = await request(app).post("/api/items").set(auth(sup)).send({ sku: "GP-900", name: "Bad GST", categoryId, salePrice: 1, purchasePrice: 1, gstRate: 31 });
    assert.equal(badGst.status, 422);
    const twice = await request(app).post("/api/items").set(auth(sup)).send({
      sku: "GP-901", name: "Twice", categoryId, salePrice: 1, purchasePrice: 1,
      openingStocks: [{ storeId: jashId, quantity: 1 }, { storeId: jashId, quantity: 2 }],
    });
    assert.equal(twice.status, 422);
  });

  it("superadmin creates a second item in square feet with zero opening stock", async () => {
    const res = await request(app).post("/api/items").set(auth(sup)).send({
      sku: "GP-002", name: "Marble Ivory Slab", categoryId, unit: "sq ft", salePrice: 120, purchasePrice: 80,
      openingStocks: [{ storeId: jashId, quantity: 0, lowStockLevel: 0 }],
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.item.unit, "sq ft");
    item2 = res.body.item.id;
  });

  it("superadmin changes an item's unit and category; invalid category is refused", async () => {
    const ok = await request(app).patch(`/api/items/${item2}`).set(auth(sup)).send({ unit: "piece" });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.item.unit, "piece");
    const bad = await request(app).patch(`/api/items/${item2}`).set(auth(sup)).send({ categoryId: new mongoose.Types.ObjectId().toString() });
    assert.equal(bad.status, 422);
  });

  it("only the superadmin sees the item catalogue with purchase prices", async () => {
    const admin = await request(app).get("/api/items").set(auth(sup));
    assert.equal(admin.status, 200);
    assert.equal(admin.body.items[0].purchasePrice !== undefined, true);
    assert.equal((await request(app).get("/api/items").set(auth(mgr))).status, 403);
  });

  // ---------- Stock views ----------

  it("store manager sees their store's stock; purchase prices are hidden", async () => {
    const res = await request(app).get("/api/stock").set(auth(mgr));
    assert.equal(res.status, 200);
    assert.equal(res.body.storeId, jashId);
    const row = stockRow(res.body.items, "GP-001");
    assert.equal(row?.quantity, 20);
    assert.equal(row?.unit, "box");
    assert.equal(row?.purchasePrice, undefined);
    assert.equal(row?.salePrice, 45);
  });

  it("associate can view stock but cannot change it", async () => {
    const res = await request(app).get("/api/stock").set(auth(assoc));
    assert.equal(res.status, 200);
    assert.equal(stockRow(res.body.items, "GP-001")?.quantity, 20);
    const adjust = await request(app).post("/api/stock/adjust").set(auth(assoc))
      .send({ itemId: item1, change: 1, reason: "Trying to change" });
    assert.equal(adjust.status, 403);
  });

  it("store manager cannot view another store's stock", async () => {
    assert.equal((await request(app).get(`/api/stock?storeId=${raiId}`).set(auth(mgr))).status, 403);
  });

  it("superadmin must name the store for stock views", async () => {
    assert.equal((await request(app).get("/api/stock").set(auth(sup))).status, 400);
    const res = await request(app).get(`/api/stock?storeId=${raiId}`).set(auth(sup));
    assert.equal(res.status, 200);
    assert.equal(stockRow(res.body.items, "GP-001")?.quantity, 5);
    assert.equal(stockRow(res.body.items, "GP-001")?.purchasePrice, 30);
  });

  // ---------- Adjustments and stock rules ----------

  it("manager adds stock with a reason and the quantity updates", async () => {
    const res = await request(app).post("/api/stock/adjust").set(auth(mgr))
      .send({ itemId: item1, change: 5, reason: "Found extra boxes on shelf" });
    assert.equal(res.status, 200);
    assert.equal(res.body.quantity, 25);
  });

  it("adjustments need a reason and a non-zero quantity", async () => {
    assert.equal((await request(app).post("/api/stock/adjust").set(auth(mgr)).send({ itemId: item1, change: 1, reason: "" })).status, 422);
    assert.equal((await request(app).post("/api/stock/adjust").set(auth(mgr)).send({ itemId: item1, change: 0, reason: "Nothing" })).status, 422);
  });

  it("stock can never go below zero", async () => {
    const res = await request(app).post("/api/stock/adjust").set(auth(mgr))
      .send({ itemId: item1, change: -30, reason: "Too many" });
    assert.equal(res.status, 409);
    assert.match(res.body.error, /Not enough/);
    assert.equal(stockRow((await request(app).get("/api/stock").set(auth(mgr))).body.items, "GP-001")?.quantity, 25);
  });

  it("low-stock items are flagged and can be filtered", async () => {
    await request(app).post("/api/stock/adjust").set(auth(mgr)).send({ itemId: item1, change: -21, reason: "Broken in delivery" });
    const low = await request(app).get("/api/stock?lowOnly=true").set(auth(mgr));
    assert.equal(low.status, 200);
    const row = stockRow(low.body.items, "GP-001");
    assert.equal(row?.quantity, 4);
    assert.equal(row?.isLow, true);
  });

  it("quantities allow up to 3 decimal places", async () => {
    const ok = await request(app).post("/api/stock/adjust").set(auth(mgr)).send({ itemId: item2, change: 0.5, reason: "Offcut counted" });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.quantity, 0.5);
    const tooPrecise = await request(app).post("/api/stock/adjust").set(auth(mgr)).send({ itemId: item2, change: 0.0005, reason: "Too precise" });
    assert.equal(tooPrecise.status, 422);
  });

  it("superadmin adjusting must name the store", async () => {
    assert.equal((await request(app).post("/api/stock/adjust").set(auth(sup)).send({ itemId: item1, change: 1, reason: "Test" })).status, 400);
  });

  it("manager updates the low-stock level for their store", async () => {
    const res = await request(app).patch(`/api/stock/${item1}/low-level`).set(auth(mgr)).send({ lowStockLevel: 6 });
    assert.equal(res.status, 200);
    const row = stockRow((await request(app).get("/api/stock?lowOnly=true").set(auth(mgr))).body.items, "GP-001");
    assert.equal(row?.lowStockLevel, 6);
  });

  // ---------- Opening stock ----------

  it("opening stock can be set once, before any movement, by the superadmin only", async () => {
    assert.equal((await request(app).put("/api/stock/opening").set(auth(mgr))
      .send({ storeId: jashId, itemId: item3 || item2, quantity: 1, lowStockLevel: 0 })).status, 403);
  });

  it("opening stock is locked once the item has movements", async () => {
    const res = await request(app).put("/api/stock/opening").set(auth(sup))
      .send({ storeId: jashId, itemId: item1, quantity: 50, lowStockLevel: 0 });
    assert.equal(res.status, 409);
  });

  it("a brand-new item can get opening stock later, and then it is locked", async () => {
    const created = await request(app).post("/api/items").set(auth(sup)).send({ sku: "GP-003", name: "Matte Grey", categoryId, salePrice: 30, purchasePrice: 20 });
    item3 = created.body.item.id;
    const first = await request(app).put("/api/stock/opening").set(auth(sup))
      .send({ storeId: raiId, itemId: item3, quantity: 12, lowStockLevel: 3 });
    assert.equal(first.status, 200);
    const again = await request(app).put("/api/stock/opening").set(auth(sup))
      .send({ storeId: raiId, itemId: item3, quantity: 99, lowStockLevel: 3 });
    assert.equal(again.status, 409);
  });

  // ---------- Ledger ----------

  it("ledger lists every movement with the balance after each one", async () => {
    const res = await request(app).get(`/api/stock/ledger?itemId=${item1}`).set(auth(mgr));
    assert.equal(res.status, 200);
    const types = res.body.entries.map((e: { type: string }) => e.type);
    assert.ok(types.includes("opening"));
    assert.ok(types.includes("adjustment"));
    assert.equal(res.body.entries[0].balanceAfter, 4);
  });

  // ---------- Transfers ----------

  it("associate cannot request a transfer", async () => {
    const res = await request(app).post("/api/transfers").set(auth(assoc))
      .send({ toStoreId: raiId, lines: [{ itemId: item1, quantity: 1 }] });
    assert.equal(res.status, 403);
  });

  it("transfer to the same store is refused", async () => {
    const res = await request(app).post("/api/transfers").set(auth(mgr))
      .send({ toStoreId: jashId, lines: [{ itemId: item1, quantity: 1 }] });
    assert.equal(res.status, 422);
  });

  it("transfer needs at least one line with a positive quantity", async () => {
    assert.equal((await request(app).post("/api/transfers").set(auth(mgr)).send({ toStoreId: raiId, lines: [] })).status, 422);
    assert.equal((await request(app).post("/api/transfers").set(auth(mgr)).send({ toStoreId: raiId, lines: [{ itemId: item1, quantity: 0 }] })).status, 422);
  });

  it("a transfer larger than the store's stock is refused at request time", async () => {
    const res = await request(app).post("/api/transfers").set(auth(mgr))
      .send({ toStoreId: raiId, lines: [{ itemId: item1, quantity: 10 }] });
    assert.equal(res.status, 409);
    assert.match(res.body.error, /Not enough stock/);
  });

  it("manager requests a valid transfer; stock does not move until approval", async () => {
    const res = await request(app).post("/api/transfers").set(auth(mgr))
      .send({ toStoreId: raiId, note: "RAI is out of this tile", lines: [{ itemId: item1, quantity: 3 }] });
    assert.equal(res.status, 201);
    assert.equal(res.body.transfer.status, "pending");
    assert.equal(res.body.transfer.transferNo, "TR-00001");
    tr1 = res.body.transfer.id;
    assert.equal(stockRow((await request(app).get("/api/stock").set(auth(mgr))).body.items, "GP-001")?.quantity, 4);
  });

  it("manager requests a second transfer, then cancels it", async () => {
    const created = await request(app).post("/api/transfers").set(auth(mgr))
      .send({ toStoreId: raiId, lines: [{ itemId: item1, quantity: 1 }] });
    tr2 = created.body.transfer.id;
    const cancelled = await request(app).post(`/api/transfers/${tr2}/cancel`).set(auth(mgr));
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.transfer.status, "cancelled");
    const again = await request(app).post(`/api/transfers/${tr2}/cancel`).set(auth(mgr));
    assert.equal(again.status, 409);
  });

  it("store manager cannot approve transfers", async () => {
    assert.equal((await request(app).post(`/api/transfers/${tr1}/approve`).set(auth(mgr)).send({})).status, 403);
  });

  it("superadmin approves; stock moves from source to destination with ledger rows", async () => {
    const res = await request(app).post(`/api/transfers/${tr1}/approve`).set(auth(sup)).send({ note: "Approved" });
    assert.equal(res.status, 200);
    assert.equal(res.body.transfer.status, "approved");
    const src = stockRow((await request(app).get("/api/stock").set(auth(mgr))).body.items, "GP-001");
    const dst = stockRow((await request(app).get(`/api/stock?storeId=${raiId}`).set(auth(sup))).body.items, "GP-001");
    assert.equal(src?.quantity, 1);
    assert.equal(dst?.quantity, 8);
    const out = await StockLedger.findOne({ type: "transfer_out", reference: "TR-00001" }).lean();
    const inn = await StockLedger.findOne({ type: "transfer_in", reference: "TR-00001" }).lean();
    assert.equal(out?.change, -3);
    assert.equal(inn?.change, 3);
  });

  it("an approved transfer cannot be approved or rejected again", async () => {
    assert.equal((await request(app).post(`/api/transfers/${tr1}/approve`).set(auth(sup)).send({})).status, 409);
    assert.equal((await request(app).post(`/api/transfers/${tr1}/reject`).set(auth(sup)).send({ note: "Late" })).status, 409);
  });

  it("superadmin rejects a transfer with a reason; stock is unchanged", async () => {
    const created = await request(app).post("/api/transfers").set(auth(mgr))
      .send({ toStoreId: raiId, lines: [{ itemId: item1, quantity: 1 }] });
    tr3 = created.body.transfer.id;
    const res = await request(app).post(`/api/transfers/${tr3}/reject`).set(auth(sup)).send({ note: "Send next week" });
    assert.equal(res.status, 200);
    assert.equal(res.body.transfer.status, "rejected");
    assert.equal(res.body.transfer.reviewNote, "Send next week");
    assert.equal(stockRow((await request(app).get("/api/stock").set(auth(mgr))).body.items, "GP-001")?.quantity, 1);
  });

  it("approval that finds stock short leaves the transfer pending and moves nothing", async () => {
    await request(app).post("/api/stock/adjust").set(auth(mgr)).send({ itemId: item2, change: 9.5, reason: "Stock count correction" });
    const created = await request(app).post("/api/transfers").set(auth(mgr))
      .send({ toStoreId: raiId, lines: [{ itemId: item2, quantity: 8 }] });
    assert.equal(created.status, 201);
    tr4 = created.body.transfer.id;

    // Stock drops after the request was made.
    await request(app).post("/api/stock/adjust").set(auth(mgr)).send({ itemId: item2, change: -5, reason: "Sample cut" });

    const res = await request(app).post(`/api/transfers/${tr4}/approve`).set(auth(sup)).send({});
    assert.equal(res.status, 409);
    assert.match(res.body.error, /Not enough/);

    const still = await request(app).get(`/api/transfers/${tr4}`).set(auth(sup));
    assert.equal(still.body.transfer.status, "pending");
    assert.equal(stockRow((await request(app).get("/api/stock").set(auth(mgr))).body.items, "GP-002")?.quantity, 5);
  });

  it("transfer visibility: stores see their own transfers, the superadmin sees all", async () => {
    const mine = await request(app).get("/api/transfers").set(auth(mgr));
    assert.equal(mine.status, 200);
    assert.ok(mine.body.transfers.length >= 3);
    const pending = await request(app).get("/api/transfers?status=pending").set(auth(sup));
    assert.ok(pending.body.transfers.every((t: { status: string }) => t.status === "pending"));
    const incoming = await request(app).get(`/api/transfers?storeId=${raiId}`).set(auth(sup));
    assert.ok(incoming.body.transfers.length >= 1);
    assert.equal((await request(app).get(`/api/transfers/${tr1}`).set(auth(assoc))).status, 200);
  });

  // ---------- Integrity ----------

  it("deactivated items leave the stock list and cannot be transferred", async () => {
    const created = await request(app).post("/api/items").set(auth(sup)).send({ sku: "GP-009", name: "Discontinued", categoryId, salePrice: 1, purchasePrice: 1, openingStocks: [{ storeId: jashId, quantity: 2 }] });
    const id = created.body.item.id;
    await request(app).patch(`/api/items/${id}`).set(auth(sup)).send({ isActive: false });
    const list = await request(app).get("/api/stock").set(auth(mgr));
    assert.equal(stockRow(list.body.items, "GP-009"), undefined);
    const transfer = await request(app).post("/api/transfers").set(auth(mgr)).send({ toStoreId: raiId, lines: [{ itemId: id, quantity: 1 }] });
    assert.equal(transfer.status, 422);
  });

  it("for every store and item, the ledger adds up to the current quantity", async () => {
    const rows = await Stock.find().lean();
    for (const row of rows) {
      const ledger = await StockLedger.find({ storeId: row.storeId, itemId: row.itemId }).lean();
      const sum = Math.round(ledger.reduce((total, entry) => total + entry.change, 0) * 1000) / 1000;
      assert.equal(sum, row.quantity, `ledger mismatch for store ${row.storeId} item ${row.itemId}`);
    }
  });

  it("total stock is conserved by approved transfers", async () => {
    const before = await StockLedger.aggregate([{ $match: { itemId: new mongoose.Types.ObjectId(item1) } }, { $group: { _id: null, total: { $sum: "$change" } } }]);
    const stockTotal = await Stock.aggregate([{ $match: { itemId: new mongoose.Types.ObjectId(item1) } }, { $group: { _id: null, total: { $sum: "$quantity" } } }]);
    assert.equal(before[0]?.total, stockTotal[0]?.total);
  });

  it("every stock change, category, item and transfer decision is in the audit log", async () => {
    const actions = (await AuditLog.find().lean()).map((entry) => entry.action);
    for (const expected of ["category_created", "item_created", "item_updated", "stock_adjusted", "opening_stock_set", "transfer_requested", "transfer_cancelled", "transfer_approved", "transfer_rejected"]) {
      assert.ok(actions.includes(expected), `missing audit entry: ${expected}`);
    }
  });

  it("any signed-in user can see the active store directory, without GST details", async () => {
    const res = await request(app).get("/api/stores/directory").set(auth(assoc));
    assert.equal(res.status, 200);
    assert.ok(res.body.stores.some((s: { code: string }) => s.code === "RAI1"));
    assert.ok(!JSON.stringify(res.body).includes("gstin"));
    assert.equal((await request(app).get("/api/stores/directory")).status, 401);
  });

  it("signing in still works for the manager", async () => {
    assert.equal((await signIn(MGR_EMAIL, MGR_TEMP)).status, 200);
  });
});
