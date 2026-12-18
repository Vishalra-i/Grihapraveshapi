import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { app, closeDb, resetDb, SUPER_EMAIL, SUPER_PASSWORD, tokenFor } from "./helpers.js";

const JM = "manager.jashpur@grihapravesh.site", JA = "assoc.jashpur@grihapravesh.site";
const PW = "Staff-Temp-Pass-2026";

describe("Griha API: phase 5 day closing", () => {
  let sup = "", jm = "", ja = "", jash = "", gp1 = "", customer = "", cancelledId = "";
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  before(async () => {
    await resetDb();
    sup = await tokenFor(SUPER_EMAIL, SUPER_PASSWORD);
    jash = (await request(app).post("/api/stores").set(auth(sup)).send({ name: "Griha Pravesh Jashpur", code: "JASH1" })).body.store.id;
    await request(app).post("/api/store-users").set(auth(sup)).send({ name: "Jashpur Manager", email: JM, role: "storeManager", storeId: jash, temporaryPassword: PW });
    await request(app).post("/api/store-users").set(auth(sup)).send({ name: "Jashpur Associate", email: JA, role: "associate", storeId: jash, temporaryPassword: PW });
    jm = await tokenFor(JM, PW);
    ja = await tokenFor(JA, PW);
    const cat = (await request(app).post("/api/categories").set(auth(sup)).send({ name: "Floor Tiles" })).body.category.id;
    gp1 = (await request(app).post("/api/items").set(auth(sup)).send({
      sku: "GP-001", name: "Calacatta Gold", categoryId: cat, salePrice: 118, purchasePrice: 80,
      openingStocks: [{ storeId: jash, quantity: 50, lowStockLevel: 0 }],
    })).body.item.id;

    // Today's sales: store GST is off, so totals equal the line amounts.
    await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "cash", lines: [{ itemId: gp1, quantity: 2 }] });
    await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "upi", lines: [{ itemId: gp1, quantity: 1 }] });
    await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "card", lines: [{ itemId: gp1, quantity: 1 }] });
    customer = (await request(app).post("/api/customers").set(auth(ja)).send({ name: "Ravi Sahu", phone: "9876543210", creditLimit: 1000 })).body.customer.id;
    await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "credit", customerId: customer, paidAmount: 50, lines: [{ itemId: gp1, quantity: 2 }] });
    await request(app).post(`/api/customers/${customer}/payments`).set(auth(ja)).send({ amount: 100, mode: "cash" });
    await request(app).post(`/api/customers/${customer}/payments`).set(auth(ja)).send({ amount: 20, mode: "upi" });
    const cancelled = await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "cash", lines: [{ itemId: gp1, quantity: 1 }] });
    cancelledId = cancelled.body.invoice.id;
    await request(app).post(`/api/invoices/${cancelledId}/cancel`).set(auth(jm)).send({ reason: "Entered by mistake" });
  });
  after(closeDb);

  it("the day summary splits totals by payment mode and works out the expected cash", async () => {
    const res = await request(app).get(`/api/day-closing?date=${today}`).set(auth(jm));
    assert.equal(res.status, 200);
    const s = res.body.summary;
    assert.equal(s.cashSales, 236);
    assert.equal(s.upiSales, 118);
    assert.equal(s.cardSales, 118);
    assert.equal(s.creditSales, 236);
    assert.equal(s.creditPaidNow, 50);
    assert.equal(s.paymentsCash, 100);
    assert.equal(s.paymentsUpi, 20);
    assert.equal(s.expectedCash, 336);
    assert.equal(s.invoiceCount, 4);
    assert.equal(s.cancelledCount, 1);
    assert.equal(res.body.closing, null);
  });

  it("the manager closes the day with the counted cash and the difference is saved", async () => {
    const res = await request(app).post("/api/day-closing").set(auth(jm)).send({ date: today, countedCash: 330, note: "Short by 6, checked twice" });
    assert.equal(res.status, 201);
    assert.equal(res.body.closing.expectedCash, 336);
    assert.equal(res.body.closing.countedCash, 330);
    assert.equal(res.body.closing.difference, -6);
  });

  it("a day can only be closed once", async () => {
    const res = await request(app).post("/api/day-closing").set(auth(jm)).send({ date: today, countedCash: 336 });
    assert.equal(res.status, 409);
  });

  it("the summary now shows the saved closing, and it appears in history", async () => {
    const res = await request(app).get(`/api/day-closing?date=${today}`).set(auth(jm));
    assert.equal(res.body.closing.difference, -6);
    const history = await request(app).get("/api/day-closing/history").set(auth(jm));
    assert.equal(history.body.closings.length, 1);
  });

  it("associates cannot see or close the day", async () => {
    assert.equal((await request(app).get(`/api/day-closing?date=${today}`).set(auth(ja))).status, 403);
    assert.equal((await request(app).post("/api/day-closing").set(auth(ja)).send({ date: "2026-12-01", countedCash: 0 })).status, 403);
  });

  it("the date must be in the right format", async () => {
    assert.equal((await request(app).get("/api/day-closing?date=16-12-2026").set(auth(jm))).status, 422);
  });
});
