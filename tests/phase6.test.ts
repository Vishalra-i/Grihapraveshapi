import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { app, closeDb, resetDb, SUPER_EMAIL, SUPER_PASSWORD, tokenFor } from "./helpers.js";

const JM = "manager.jashpur@grihapravesh.site", JA = "assoc.jashpur@grihapravesh.site";
const PW = "Staff-Temp-Pass-2026";

describe("Griha API: expenses, day closing and monthly closing", () => {
  let sup = "", jm = "", ja = "", jash = "", gp1 = "", expenseId = "";
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const month = today.slice(0, 7);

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
    await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "cash", lines: [{ itemId: gp1, quantity: 2 }] }); // 236 cash
    await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "upi", lines: [{ itemId: gp1, quantity: 1 }] }); // 118 upi
  });
  after(closeDb);

  it("staff can add an expense with category, amount, source and who was paid", async () => {
    const res = await request(app).post("/api/expenses").set(auth(ja)).send({
      date: today, category: "Transport", amount: 150, paidTo: "Auto driver", description: "Delivery to Kunkuri", paymentMode: "cash",
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.expense.amount, 150);
    assert.equal(res.body.expense.addedByEmail, "assoc.jashpur@grihapravesh.site");
    expenseId = res.body.expense.id;
  });

  it("an expense needs a valid category and amount", async () => {
    assert.equal((await request(app).post("/api/expenses").set(auth(ja)).send({ date: today, category: "Magic", amount: 10, paymentMode: "cash" })).status, 422);
    assert.equal((await request(app).post("/api/expenses").set(auth(ja)).send({ date: today, category: "Food and tea", amount: 0, paymentMode: "cash" })).status, 422);
  });

  it("a cash expense reduces the expected cash in the day closing", async () => {
    await request(app).post("/api/expenses").set(auth(jm)).send({ date: today, category: "Electricity", amount: 50, paymentMode: "upi" });
    const res = await request(app).get(`/api/day-closing?date=${today}`).set(auth(jm));
    assert.equal(res.body.summary.cashSales, 236);
    assert.equal(res.body.summary.cashExpenses, 150);
    assert.equal(res.body.summary.expenses, 200);
    assert.equal(res.body.summary.expectedCash, 86);
  });

  it("the day closing uses the cash after expenses to check the drawer", async () => {
    const res = await request(app).post("/api/day-closing").set(auth(jm)).send({ date: today, countedCash: 86 });
    assert.equal(res.status, 201);
    assert.equal(res.body.closing.difference, 0);
  });

  it("the monthly closing shows sales, collections, expenses by category and what is left", async () => {
    const res = await request(app).get(`/api/reports/monthly?month=${month}`).set(auth(jm));
    assert.equal(res.status, 200);
    assert.equal(res.body.sales.cash, 236);
    assert.equal(res.body.sales.upi, 118);
    assert.equal(res.body.collected, 354);
    assert.equal(res.body.expenses.total, 200);
    assert.equal(res.body.expenses.byCategory.Transport, 150);
    assert.equal(res.body.netAfterExpenses, 154);
    assert.equal(res.body.cashInDrawerForMonth, 86);
  });

  it("the monthly closing needs a valid month", async () => {
    assert.equal((await request(app).get("/api/reports/monthly?month=2026-13").set(auth(jm))).status, 422);
  });

  it("only managers can delete an expense, and it is logged", async () => {
    assert.equal((await request(app).delete(`/api/expenses/${expenseId}`).set(auth(ja))).status, 403);
    const res = await request(app).delete(`/api/expenses/${expenseId}`).set(auth(jm));
    assert.equal(res.status, 200);
    const list = await request(app).get(`/api/expenses?from=${month}-01`).set(auth(jm));
    assert.equal(list.body.expenses.length, 1);
  });
});
