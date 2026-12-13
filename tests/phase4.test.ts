import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { app, closeDb, resetDb, SUPER_EMAIL, SUPER_PASSWORD, tokenFor } from "./helpers.js";

const JM = "manager.jashpur@grihapravesh.site", JA = "assoc.jashpur@grihapravesh.site", RM = "manager.raipur@grihapravesh.site";
const PW = "Staff-Temp-Pass-2026";

function bytes(path: string, token: string) {
  return request(app).get(path).set({ Authorization: `Bearer ${token}` }).buffer(true).parse((r, cb) => {
    const chunks: Buffer[] = [];
    r.on("data", (c: Buffer) => chunks.push(c));
    r.on("end", () => cb(null, Buffer.concat(chunks)));
  });
}

describe("Griha API: customer details, delivery address and the full customer ledger", () => {
  let sup = "", jm = "", ja = "", rm = "";
  let jash = "", rai = "", gp1 = "", customerId = "", deliveryInvoice = "", creditInvoice = "";
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  before(async () => {
    await resetDb();
    sup = await tokenFor(SUPER_EMAIL, SUPER_PASSWORD);
    jash = (await request(app).post("/api/stores").set(auth(sup)).send({ name: "Griha Pravesh Jashpur", code: "JASH1" })).body.store.id;
    rai = (await request(app).post("/api/stores").set(auth(sup)).send({ name: "Griha Pravesh Raipur", code: "RAI1" })).body.store.id;
    await request(app).patch(`/api/stores/${jash}`).set(auth(sup)).send({ maxDiscountPercent: 10, priceIncludesGst: true, invoicePrefix: "GPJ" });
    await request(app).post("/api/store-users").set(auth(sup)).send({ name: "Jashpur Manager", email: JM, role: "storeManager", storeId: jash, temporaryPassword: PW });
    await request(app).post("/api/store-users").set(auth(sup)).send({ name: "Jashpur Associate", email: JA, role: "associate", storeId: jash, temporaryPassword: PW });
    await request(app).post("/api/store-users").set(auth(sup)).send({ name: "Raipur Manager", email: RM, role: "storeManager", storeId: rai, temporaryPassword: PW });
    jm = await tokenFor(JM, PW);
    ja = await tokenFor(JA, PW);
    rm = await tokenFor(RM, PW);
    const cat = (await request(app).post("/api/categories").set(auth(sup)).send({ name: "Floor Tiles" })).body.category.id;
    gp1 = (await request(app).post("/api/items").set(auth(sup)).send({
      sku: "GP-001", name: "Calacatta Gold", categoryId: cat, salePrice: 118, purchasePrice: 80, gstRate: 18,
      openingStocks: [{ storeId: jash, quantity: 50, lowStockLevel: 5 }],
    })).body.item.id;
  });
  after(closeDb);

  it("a sale can carry a delivery address, and a new customer can be saved with an address", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "upi",
      newCustomer: { name: "Sunita Verma", phone: "9811100011", address: "Ward 4, Kunkuri Road" },
      deliveryAddress: "House 12, Ward 4, Kunkuri Road, Jashpur",
      lines: [{ itemId: gp1, quantity: 2 }],
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.invoice.deliveryAddress, "House 12, Ward 4, Kunkuri Road, Jashpur");
    assert.equal(res.body.invoice.customerName, "Sunita Verma");
    customerId = res.body.invoice.customerId;
    deliveryInvoice = res.body.invoice.id;
    const detail = await request(app).get(`/api/customers/${customerId}`).set(auth(ja));
    assert.equal(detail.body.customer.address, "Ward 4, Kunkuri Road");
  });

  it("a sale without a delivery address stores none", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "cash", customerId, lines: [{ itemId: gp1, quantity: 1 }] });
    assert.equal(res.status, 201);
    assert.equal(res.body.invoice.deliveryAddress, "");
  });

  it("the invoice PDF prints as a valid PDF when a delivery address is present", async () => {
    const res = await bytes(`/api/invoices/${deliveryInvoice}/pdf`, ja);
    assert.equal(res.status, 200);
    assert.equal((res.body as Buffer).subarray(0, 4).toString(), "%PDF");
  });

  it("a credit sale with part paid, then a payment, is in the ledger with the running balance", async () => {
    const credit = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "credit", customerId, paidAmount: 50, lines: [{ itemId: gp1, quantity: 2 }],
    });
    assert.equal(credit.status, 201);
    creditInvoice = credit.body.invoice.id;
    await request(app).post(`/api/customers/${customerId}/payments`).set(auth(ja)).send({ amount: 100, mode: "cash" });

    const ledger = await request(app).get(`/api/customers/${customerId}/ledger`).set(auth(ja));
    assert.equal(ledger.status, 200);
    const rows = ledger.body.rows;
    // Every bill appears: the UPI bill, the cash bill and the credit bill, plus the amount received at the sale, and the payment.
    assert.ok(rows.some((r: { type: string; paymentMode: string }) => r.type === "sale" && r.paymentMode === "upi"));
    assert.ok(rows.some((r: { type: string; paymentMode: string }) => r.type === "sale" && r.paymentMode === "cash"));
    assert.ok(rows.some((r: { type: string; paymentMode: string }) => r.type === "sale" && r.paymentMode === "credit"));
    assert.ok(rows.some((r: { type: string }) => r.type === "received"));
    assert.ok(rows.some((r: { type: string; credit: number }) => r.type === "payment" && r.credit === 100));
    // Balances are running totals: the UPI and cash bills net to zero, so the closing balance is the credit due less the payment.
    const detail = await request(app).get(`/api/customers/${customerId}`).set(auth(ja));
    assert.equal(ledger.body.closingBalance, detail.body.customer.balance);
    assert.equal(rows[rows.length - 1].balance, detail.body.customer.balance);
  });

  it("cancelling a credit bill reverses the amount still owed and the ledger agrees with the customer's balance", async () => {
    const cancel = await request(app).post(`/api/invoices/${creditInvoice}/cancel`).set(auth(jm)).send({ reason: "Customer returned goods" });
    assert.equal(cancel.status, 200);
    const ledger = await request(app).get(`/api/customers/${customerId}/ledger`).set(auth(ja));
    assert.ok(ledger.body.rows.some((r: { type: string }) => r.type === "cancelled"));
    const detail = await request(app).get(`/api/customers/${customerId}`).set(auth(ja));
    assert.equal(ledger.body.closingBalance, detail.body.customer.balance);
  });

  it("the ledger can be limited to a date period, with the opening balance carried forward", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const res = await request(app).get(`/api/customers/${customerId}/ledger?from=${today}&to=${today}`).set(auth(ja));
    assert.equal(res.status, 200);
    assert.equal(res.body.openingBalance, 0);
    assert.ok(res.body.rows.length >= 1);
  });

  it("the ledger is not visible to another store", async () => {
    assert.equal((await request(app).get(`/api/customers/${customerId}/ledger`).set(auth(rm))).status, 404);
  });
});
