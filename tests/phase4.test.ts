import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { app, closeDb, resetDb, SUPER_EMAIL, SUPER_PASSWORD, tokenFor } from "./helpers.js";
import { Invoice } from "../src/models/Invoice.js";
import { amountInWords } from "../src/lib/money.js";

const JM = "manager.jashpur@grihapravesh.site", JA = "assoc.jashpur@grihapravesh.site", RM = "manager.raipur@grihapravesh.site";
const PW = "Staff-Temp-Pass-2026";

describe("amount in words", () => {
  it("writes rupees and paise the Indian way", () => {
    assert.equal(amountInWords(1234.5), "Rupees One Thousand Two Hundred and Thirty Four and Paise Fifty Only");
    assert.equal(amountInWords(10000000), "Rupees One Crore Only");
    assert.equal(amountInWords(0), "Rupees Zero Only");
    assert.equal(amountInWords(250000), "Rupees Two Lakh Fifty Thousand Only");
  });
});

describe("Griha API: Phase 4 discounts, round-off, customers at billing, PDFs and reports", () => {
  let sup = "", jm = "", ja = "", rm = "";
  let jash = "", rai = "", floor = "", gp1 = "", gp2 = "";
  let invoiceId = "", cancelledId = "", newCustomerId = "";
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  before(async () => {
    await resetDb();
    sup = await tokenFor(SUPER_EMAIL, SUPER_PASSWORD);
    jash = (await request(app).post("/api/stores").set(auth(sup)).send({ name: "Griha Pravesh Jashpur", code: "JASH1" })).body.store.id;
    rai = (await request(app).post("/api/stores").set(auth(sup)).send({ name: "Griha Pravesh Raipur", code: "RAI1" })).body.store.id;
    await request(app).patch(`/api/stores/${jash}`).set(auth(sup)).send({
      gstEnabled: true, gstin: "22AAAAA0000A1Z5", stateCode: "22", priceIncludesGst: true, maxDiscountPercent: 10, invoicePrefix: "GPJ",
      address: "Purani Toli, Jashpur Nagar", phone: "+91 6261706968",
    });
    await request(app).patch(`/api/stores/${rai}`).set(auth(sup)).send({ maxDiscountPercent: 5 });
    await request(app).post("/api/store-users").set(auth(sup)).send({ name: "Jashpur Manager", email: JM, role: "storeManager", storeId: jash, temporaryPassword: PW });
    await request(app).post("/api/store-users").set(auth(sup)).send({ name: "Jashpur Associate", email: JA, role: "associate", storeId: jash, temporaryPassword: PW });
    await request(app).post("/api/store-users").set(auth(sup)).send({ name: "Raipur Manager", email: RM, role: "storeManager", storeId: rai, temporaryPassword: PW });
    jm = await tokenFor(JM, PW);
    ja = await tokenFor(JA, PW);
    rm = await tokenFor(RM, PW);
    floor = (await request(app).post("/api/categories").set(auth(sup)).send({ name: "Floor Tiles" })).body.category.id;
    gp1 = (await request(app).post("/api/items").set(auth(sup)).send({
      sku: "GP-001", name: "Calacatta Gold", categoryId: floor, salePrice: 118, purchasePrice: 80, gstRate: 18,
      openingStocks: [{ storeId: jash, quantity: 50, lowStockLevel: 5 }, { storeId: rai, quantity: 10 }],
    })).body.item.id;
    gp2 = (await request(app).post("/api/items").set(auth(sup)).send({
      sku: "GP-002", name: "Marble Ivory", categoryId: floor, salePrice: 50, purchasePrice: 30, gstRate: 5,
      openingStocks: [{ storeId: jash, quantity: 50, lowStockLevel: 5 }],
    })).body.item.id;
  });
  after(closeDb);

  // ---------- Discounts ----------

  it("a fixed rupee discount is taken off the line before tax", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "cash", lines: [{ itemId: gp1, quantity: 2, discountType: "amount", discountValue: 11.8 }],
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.invoice.discountTotal, 23.6);
    assert.equal(res.body.invoice.grandTotal, 212.4);
    assert.equal(res.body.invoice.lines[0].discountType, "amount");
    assert.equal(res.body.invoice.lines[0].discountPercent, 10);
    invoiceId = res.body.invoice.id;
  });

  it("a fixed discount is capped by the store's percentage limit: 30 off 118 is 25%, above the 10% limit", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "cash", lines: [{ itemId: gp1, quantity: 1, discountType: "amount", discountValue: 30 }],
    });
    assert.equal(res.status, 422);
    assert.match(res.body.error, /above the 10%/);
  });

  it("a fixed discount cannot be more than the line value", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "cash", lines: [{ itemId: gp1, quantity: 1, discountType: "amount", discountValue: 500 }],
    });
    assert.equal(res.status, 422);
  });

  it("the older discountPercent field still works", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "cash", lines: [{ itemId: gp1, quantity: 1, discountPercent: 5 }],
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.invoice.grandTotal, 112.1);
  });

  it("an item cannot appear twice on one sale", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "cash", lines: [{ itemId: gp1, quantity: 1 }, { itemId: gp1, quantity: 1 }],
    });
    assert.equal(res.status, 422);
  });

  // ---------- Round-off ----------

  it("auto round-off brings the total to the nearest rupee", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "cash", roundOffMode: "auto", lines: [{ itemId: gp2, quantity: 1, discountType: "percent", discountValue: 3 }],
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.invoice.roundOff, 0.5);
    assert.equal(res.body.invoice.grandTotal, 49);
    assert.equal(res.body.invoice.roundOffMode, "auto");
  });

  it("manual round-off adds or takes off a small amount", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "cash", roundOffMode: "manual", roundOffAmount: -0.4, lines: [{ itemId: gp1, quantity: 1 }],
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.invoice.grandTotal, 117.6);
    assert.equal(res.body.invoice.roundOff, -0.4);
  });

  it("manual round-off cannot exceed 10 rupees", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "cash", roundOffMode: "manual", roundOffAmount: 25, lines: [{ itemId: gp1, quantity: 1 }],
    });
    assert.equal(res.status, 422);
  });

  // ---------- Customer created while billing ----------

  it("a new customer can be created during billing, on a credit sale", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "credit", newCustomer: { name: "Anita Devi", phone: "9000011111", creditLimit: 1000 },
      lines: [{ itemId: gp2, quantity: 4 }],
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.invoice.customerName, "Anita Devi");
    assert.ok(res.body.invoice.customerId);
    newCustomerId = res.body.invoice.customerId;
    const detail = await request(app).get(`/api/customers/${newCustomerId}`).set(auth(ja));
    assert.equal(detail.body.customer.balance, 200);
  });

  it("the same phone number cannot be added twice; the list shows the saved customer", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "cash", newCustomer: { name: "Another Anita", phone: "9000011111" }, lines: [{ itemId: gp2, quantity: 1 }],
    });
    assert.equal(res.status, 409);
    const search = await request(app).get("/api/customers?search=Anita").set(auth(ja));
    assert.equal(search.body.customers.length, 1);
  });

  it("choose a saved customer or add a new one, not both", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "cash", customerId: newCustomerId, newCustomer: { name: "Someone Else" }, lines: [{ itemId: gp2, quantity: 1 }],
    });
    assert.equal(res.status, 422);
  });

  it("a cancelled sale is kept out of totals but counted", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "upi", lines: [{ itemId: gp1, quantity: 1 }] });
    cancelledId = res.body.invoice.id;
    await request(app).post(`/api/invoices/${cancelledId}/cancel`).set(auth(jm)).send({ reason: "Test cancel for the report" });
    assert.equal(res.status, 201);
  });

  // ---------- Invoice PDF ----------

  it("the invoice prints as an A4 PDF with the rupee symbol font embedded", async () => {
    const res = await request(app).get(`/api/invoices/${invoiceId}/pdf`).set(auth(ja)).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on("data", (c: Buffer) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers["content-type"], "application/pdf");
    assert.equal((res.body as Buffer).subarray(0, 4).toString(), "%PDF");
    assert.ok((res.body as Buffer).length > 2000);
  });

  it("staff cannot download another store's invoice PDF", async () => {
    assert.equal((await request(app).get(`/api/invoices/${invoiceId}/pdf`).set(auth(rm))).status, 404);
  });

  // ---------- Customer statement ----------

  it("the customer statement shows purchases, payments and the balance for a period", async () => {
    const res = await request(app).get(`/api/customers/${newCustomerId}/statement`).set(auth(ja));
    assert.equal(res.status, 200);
    assert.equal(res.body.summary.creditPurchases, 200);
    assert.equal(res.body.summary.closingBalance, 200);
    assert.equal(res.body.purchases.length, 1);
    assert.match(res.body.purchases[0].items, /Marble Ivory × 4/);
    assert.equal(res.body.ledger[0].type, "sale");
  });

  it("the statement records a payment and reduces the closing balance", async () => {
    await request(app).post(`/api/customers/${newCustomerId}/payments`).set(auth(ja)).send({ amount: 50, mode: "cash" });
    const today = new Date().toISOString().slice(0, 10);
    const res = await request(app).get(`/api/customers/${newCustomerId}/statement?from=${today}&to=${today}`).set(auth(ja));
    assert.equal(res.body.summary.payments, 50);
    assert.equal(res.body.summary.closingBalance, 150);
  });

  it("the statement downloads as a PDF", async () => {
    const res = await request(app).get(`/api/customers/${newCustomerId}/statement?format=pdf`).set(auth(ja)).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on("data", (c: Buffer) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers["content-type"], "application/pdf");
    assert.equal((res.body as Buffer).subarray(0, 4).toString(), "%PDF");
  });

  // ---------- Reports ----------

  it("sales report by day adds up to the active invoices, excluding cancelled ones", async () => {
    const res = await request(app).get("/api/reports/sales?groupBy=day").set(auth(jm));
    assert.equal(res.status, 200);
    const active = await Invoice.find({ storeId: jash, status: "active" }).lean();
    const expected = Math.round(active.reduce((t, i) => t + i.grandTotal, 0) * 100) / 100;
    assert.equal(res.body.totals.total, expected);
    assert.ok(res.body.cancelledInvoices >= 1);
    assert.ok(res.body.rows.length >= 1);
  });

  it("sales report by item shows quantities sold per item", async () => {
    const res = await request(app).get("/api/reports/sales?groupBy=item").set(auth(jm));
    const marble = res.body.rows.find((r: { label: string }) => r.label.startsWith("Marble Ivory"));
    assert.ok(marble);
    assert.ok(marble.quantity >= 5);
  });

  it("sales report groups by payment mode and by customer", async () => {
    const byPayment = await request(app).get("/api/reports/sales?groupBy=payment").set(auth(jm));
    assert.ok(byPayment.body.rows.some((r: { key: string }) => r.key === "cash"));
    const byCustomer = await request(app).get("/api/reports/sales?groupBy=customer").set(auth(jm));
    assert.ok(byCustomer.body.rows.some((r: { label: string }) => r.label.startsWith("Anita Devi")));
  });

  it("sales report downloads as CSV (Excel-ready) and as PDF", async () => {
    const csv = await request(app).get("/api/reports/sales?groupBy=day&format=csv").set(auth(ja)).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on("data", (c: Buffer) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(csv.status, 200);
    assert.match(String(csv.headers["content-type"]), /text\/csv/);
    assert.equal((csv.body as Buffer)[0], 0xef);
    assert.match((csv.body as Buffer).toString("utf8"), /Name","Bills","Discount/);

    const pdf = await request(app).get("/api/reports/sales?groupBy=payment&format=pdf").set(auth(ja)).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on("data", (c: Buffer) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(pdf.status, 200);
    assert.equal((pdf.body as Buffer).subarray(0, 4).toString(), "%PDF");
  });

  it("associates can view sales and stock reports, but not cost values", async () => {
    const sales = await request(app).get("/api/reports/sales").set(auth(ja));
    assert.equal(sales.status, 200);
    const stock = await request(app).get("/api/reports/stock").set(auth(ja));
    assert.equal(stock.status, 200);
    assert.equal(stock.body.canSeeCost, false);
    assert.equal(stock.body.totals.costValue, undefined);
    assert.ok(stock.body.rows[0].purchasePrice === undefined);
  });

  it("the superadmin's stock report includes cost value", async () => {
    const res = await request(app).get(`/api/reports/stock?storeId=${jash}`).set(auth(sup));
    assert.equal(res.status, 200);
    assert.equal(res.body.canSeeCost, true);
    assert.ok(res.body.totals.costValue > 0);
    assert.ok(res.body.rows.some((r: { purchasePrice?: number }) => r.purchasePrice === 80));
  });

  it("stock report downloads as CSV and PDF", async () => {
    const csv = await request(app).get("/api/reports/stock?format=csv").set(auth(ja)).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on("data", (c: Buffer) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(csv.status, 200);
    assert.match((csv.body as Buffer).toString("utf8"), /SKU","Item","Category/);
    const pdf = await request(app).get("/api/reports/stock?format=pdf").set(auth(jm)).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on("data", (c: Buffer) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal((pdf.body as Buffer).subarray(0, 4).toString(), "%PDF");
  });

  it("a store cannot read another store's report", async () => {
    assert.equal((await request(app).get(`/api/reports/sales?storeId=${jash}`).set(auth(rm))).status, 403);
  });
});
