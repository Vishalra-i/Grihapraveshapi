import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { app, closeDb, resetDb, SUPER_EMAIL, SUPER_PASSWORD, tokenFor } from "./helpers.js";
import { AuditLog } from "../src/models/AuditLog.js";
import { Stock } from "../src/models/Stock.js";
import { StockLedger } from "../src/models/StockLedger.js";
import { CustomerLedger } from "../src/models/CustomerLedger.js";
import { Invoice } from "../src/models/Invoice.js";
import mongoose from "mongoose";

const JM = "manager.jashpur@grihapravesh.site", JA = "assoc.jashpur@grihapravesh.site", RM = "manager.raipur@grihapravesh.site";
const PW = "Staff-Temp-Pass-2026";

describe("Griha API: Phase 3 sales, purchases and dashboards", () => {
  let sup = "", jm = "", ja = "", rm = "";
  let jash = "", rai = "", floor = "", gp1 = "", gp2 = "", gp3 = "", customer = "";
  let inv1 = "", invCancel = "", approvalId = "";
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const stockOf = async (storeId: string, itemId: string) => (await Stock.findOne({ storeId, itemId }).lean())?.quantity ?? 0;

  before(async () => {
    await resetDb();
    sup = await tokenFor(SUPER_EMAIL, SUPER_PASSWORD);
    jash = (await request(app).post("/api/stores").set(auth(sup)).send({ name: "Griha Pravesh Jashpur", code: "JASH1" })).body.store.id;
    rai = (await request(app).post("/api/stores").set(auth(sup)).send({ name: "Griha Pravesh Raipur", code: "RAI1" })).body.store.id;
    // Jashpur: GST on, prices include GST, discounts up to 10%, invoice prefix GPJ.
    const settings = await request(app).patch(`/api/stores/${jash}`).set(auth(sup)).send({
      gstEnabled: true, gstin: "22AAAAA0000A1Z5", stateCode: "22", priceIncludesGst: true, maxDiscountPercent: 10, invoicePrefix: "gpj",
    });
    assert.equal(settings.status, 200);
    assert.equal(settings.body.store.invoicePrefix, "GPJ");
    await request(app).patch(`/api/stores/${rai}`).set(auth(sup)).send({ maxDiscountPercent: 5, priceIncludesGst: true });

    await request(app).post("/api/store-users").set(auth(sup)).send({ name: "Jashpur Manager", email: JM, role: "storeManager", storeId: jash, temporaryPassword: PW });
    await request(app).post("/api/store-users").set(auth(sup)).send({ name: "Jashpur Associate", email: JA, role: "associate", storeId: jash, temporaryPassword: PW });
    await request(app).post("/api/store-users").set(auth(sup)).send({ name: "Raipur Manager", email: RM, role: "storeManager", storeId: rai, temporaryPassword: PW });
    jm = await tokenFor(JM, PW);
    ja = await tokenFor(JA, PW);
    rm = await tokenFor(RM, PW);

    floor = (await request(app).post("/api/categories").set(auth(sup)).send({ name: "Floor Tiles" })).body.category.id;
    gp1 = (await request(app).post("/api/items").set(auth(sup)).send({
      sku: "GP-001", name: "Calacatta Gold", categoryId: floor, salePrice: 118, purchasePrice: 80, gstRate: 18, hsnCode: "6908",
      openingStocks: [{ storeId: jash, quantity: 20, lowStockLevel: 5 }, { storeId: rai, quantity: 4, lowStockLevel: 1 }],
    })).body.item.id;
    gp2 = (await request(app).post("/api/items").set(auth(sup)).send({
      sku: "GP-002", name: "Marble Ivory", categoryId: floor, salePrice: 50, purchasePrice: 30, gstRate: 5,
      openingStocks: [{ storeId: jash, quantity: 10, lowStockLevel: 2 }],
    })).body.item.id;
    gp3 = (await request(app).post("/api/items").set(auth(sup)).send({
      sku: "GP-003", name: "Matte Grey", categoryId: floor, salePrice: 100, purchasePrice: 60, gstRate: 0,
      openingStocks: [{ storeId: jash, quantity: 5, lowStockLevel: 0 }],
    })).body.item.id;
  });
  after(closeDb);

  it("store manager cannot change sales settings; superadmin can", async () => {
    assert.equal((await request(app).patch(`/api/stores/${jash}`).set(auth(jm)).send({ maxDiscountPercent: 50 })).status, 403);
    assert.equal((await request(app).patch(`/api/stores/${jash}`).set(auth(sup)).send({ maxDiscountPercent: 101 })).status, 422);
  });

  it("cash sale: GST-inclusive prices are split into taxable value and tax, CGST/SGST within the state", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "cash", lines: [{ itemId: gp1, quantity: 2 }] });
    assert.equal(res.status, 201);
    const inv = res.body.invoice;
    assert.match(inv.invoiceNo, /^GPJ\/\d{4}-\d{2}\/\d{5}$/);
    assert.equal(inv.grandTotal, 236);
    assert.equal(inv.taxTotal, 36);
    assert.equal(inv.cgstTotal, 18);
    assert.equal(inv.sgstTotal, 18);
    assert.equal(inv.igstTotal, 0);
    assert.equal(inv.paidAmount, 236);
    assert.equal(inv.dueAmount, 0);
    assert.equal(inv.lines[0].hsnCode, "6908");
    inv1 = inv.id;
    assert.equal(await stockOf(jash, gp1), 18);
  });

  it("discount is applied before tax and is capped by the store's limit", async () => {
    const ok = await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "cash", lines: [{ itemId: gp1, quantity: 1, discountPercent: 10 }] });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.invoice.discountTotal, 11.8);
    assert.equal(ok.body.invoice.grandTotal, 106.2);
    const tooMuch = await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "cash", lines: [{ itemId: gp1, quantity: 1, discountPercent: 15 }] });
    assert.equal(tooMuch.status, 422);
    assert.match(tooMuch.body.error, /above the 10%/);
  });

  it("a store with GST off charges no tax", async () => {
    const res = await request(app).post("/api/invoices").set(auth(rm)).send({ paymentMode: "cash", lines: [{ itemId: gp1, quantity: 1 }] });
    assert.equal(res.status, 201);
    assert.equal(res.body.invoice.taxTotal, 0);
    assert.equal(res.body.invoice.grandTotal, 118);
    assert.equal(res.body.invoice.gstEnabled, false);
  });

  it("sale to another state is charged IGST", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "cash", placeOfSupplyState: "19", lines: [{ itemId: gp2, quantity: 1 }] });
    assert.equal(res.status, 201);
    assert.equal(res.body.invoice.isInterState, true);
    assert.equal(res.body.invoice.igstTotal, 2.38);
    assert.equal(res.body.invoice.cgstTotal, 0);
  });

  it("cash, UPI and card sales are paid in full", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "cash", paidAmount: 10, lines: [{ itemId: gp3, quantity: 1 }] });
    assert.equal(res.status, 422);
  });

  it("credit sale needs a saved customer", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "credit", lines: [{ itemId: gp3, quantity: 1 }] });
    assert.equal(res.status, 422);
  });

  it("customers are unique by phone within a store", async () => {
    const res = await request(app).post("/api/customers").set(auth(ja)).send({ name: "Ravi Sahu", phone: "9876543210", creditLimit: 500 });
    assert.equal(res.status, 201);
    customer = res.body.customer.id;
    assert.equal((await request(app).post("/api/customers").set(auth(ja)).send({ name: "Ravi Copy", phone: "9876543210" })).status, 409);
    assert.equal((await request(app).post("/api/customers").set(auth(rm)).send({ name: "Ravi Raipur", phone: "9876543210" })).status, 201);
  });

  it("credit sale records the amount owed in the customer's ledger", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "credit", customerId: customer, paidAmount: 50, lines: [{ itemId: gp2, quantity: 4 }],
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.invoice.grandTotal, 200);
    assert.equal(res.body.invoice.dueAmount, 150);
    const detail = await request(app).get(`/api/customers/${customer}`).set(auth(ja));
    assert.equal(detail.body.customer.balance, 150);
  });

  it("credit limit blocks a sale that would take the customer over", async () => {
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({
      paymentMode: "credit", customerId: customer, lines: [{ itemId: gp1, quantity: 4 }],
    });
    assert.equal(res.status, 409);
    assert.match(res.body.error, /credit limit/);
  });

  it("payments reduce the balance and cannot exceed what is owed", async () => {
    const paid = await request(app).post(`/api/customers/${customer}/payments`).set(auth(ja)).send({ amount: 150, mode: "cash" });
    assert.equal(paid.status, 201);
    assert.equal(paid.body.balance, 0);
    assert.equal((await request(app).post(`/api/customers/${customer}/payments`).set(auth(ja)).send({ amount: 10 })).status, 422);
  });

  it("customer record shows cash and credit purchases side by side", async () => {
    const res = await request(app).get(`/api/customers/${customer}`).set(auth(ja));
    assert.equal(res.body.creditPurchases, 200);
    assert.equal(res.body.cashPurchases, 0);
    assert.ok(res.body.invoices.length >= 1);
    assert.ok(res.body.ledger.some((l: { type: string }) => l.type === "payment"));
  });

  it("a sale that needs more stock than the store has is blocked and offers an approval request", async () => {
    // Jashpur has 5 Marble Ivory left after the earlier sales.
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "cash", lines: [{ itemId: gp2, quantity: 7 }] });
    assert.equal(res.status, 409);
    assert.equal(res.body.details.approvalAvailable, true);
    assert.equal(res.body.details.shortages[0].available, 5);
    assert.equal(res.body.details.shortages[0].needed, 7);
    assert.equal(await stockOf(jash, gp2), 5);
  });

  it("a short sale is not blocked on the wrong line: nothing moves when any line is short", async () => {
    const before = await stockOf(jash, gp1);
    const res = await request(app).post("/api/invoices").set(auth(ja)).send({ paymentMode: "cash", lines: [{ itemId: gp1, quantity: 1 }, { itemId: gp2, quantity: 100 }] });
    assert.equal(res.status, 409);
    assert.equal(await stockOf(jash, gp1), before);
  });

  it("store staff can send that sale to the admin; no stock moves yet", async () => {
    const res = await request(app).post("/api/sale-approvals").set(auth(ja)).send({ paymentMode: "cash", lines: [{ itemId: gp2, quantity: 7 }] });
    assert.equal(res.status, 201);
    assert.equal(res.body.request.status, "pending");
    approvalId = res.body.request.id;
    assert.equal(await stockOf(jash, gp2), 5);
  });

  it("a sale with enough stock is not sent for approval", async () => {
    const res = await request(app).post("/api/sale-approvals").set(auth(ja)).send({ paymentMode: "cash", lines: [{ itemId: gp3, quantity: 1 }] });
    assert.equal(res.status, 422);
  });

  it("only the superadmin approves; staff cannot", async () => {
    assert.equal((await request(app).post(`/api/sale-approvals/${approvalId}/approve`).set(auth(jm)).send({})).status, 403);
  });

  it("approval creates the invoice and lets stock go below zero for that sale only", async () => {
    const res = await request(app).post(`/api/sale-approvals/${approvalId}/approve`).set(auth(sup)).send({ note: "Customer is a regular" });
    assert.equal(res.status, 200);
    assert.equal(res.body.invoice.approvedOversell, true);
    assert.equal(res.body.approval.status, "approved");
    assert.equal(await stockOf(jash, gp2), -2);
  });

  it("an approved request cannot be approved or rejected again", async () => {
    assert.equal((await request(app).post(`/api/sale-approvals/${approvalId}/approve`).set(auth(sup)).send({})).status, 409);
    assert.equal((await request(app).post(`/api/sale-approvals/${approvalId}/reject`).set(auth(sup)).send({ note: "late" })).status, 409);
  });

  it("a rejected request creates no invoice and moves no stock", async () => {
    const req = await request(app).post("/api/sale-approvals").set(auth(ja)).send({ paymentMode: "cash", lines: [{ itemId: gp2, quantity: 9 }] });
    const rej = await request(app).post(`/api/sale-approvals/${req.body.request.id}/reject`).set(auth(sup)).send({ note: "Not enough stock to promise" });
    assert.equal(rej.status, 200);
    assert.equal(rej.body.request.status, "rejected");
    assert.equal(await stockOf(jash, gp2), -2);
  });

  it("cancelling an invoice puts the stock back and reverses the customer's balance", async () => {
    const cash = await request(app).post("/api/invoices").set(auth(jm)).send({ paymentMode: "cash", lines: [{ itemId: gp1, quantity: 3 }] });
    invCancel = cash.body.invoice.id;
    const before = await stockOf(jash, gp1);
    assert.equal((await request(app).post(`/api/invoices/${invCancel}/cancel`).set(auth(ja)).send({ reason: "Wrong item" })).status, 403);
    const res = await request(app).post(`/api/invoices/${invCancel}/cancel`).set(auth(jm)).send({ reason: "Customer changed mind" });
    assert.equal(res.status, 200);
    assert.equal(res.body.invoice.status, "cancelled");
    assert.equal(await stockOf(jash, gp1), before + 3);
    assert.equal((await request(app).post(`/api/invoices/${invCancel}/cancel`).set(auth(jm)).send({ reason: "again" })).status, 409);
  });

  it("a store manager's dashboard shows sales, low stock and negative stock", async () => {
    const res = await request(app).get("/api/dashboard/store").set(auth(jm));
    assert.equal(res.status, 200);
    assert.ok(res.body.todaySales > 0);
    assert.ok(res.body.todayOrders >= 1);
    assert.ok(res.body.allTimeSales >= res.body.todaySales);
    assert.equal(res.body.negativeStockCount, 1);
    assert.ok(res.body.notSold90Days.some((i: { sku: string }) => i.sku === "GP-003"));
    assert.ok(Array.isArray(res.body.recentInvoices));
  });

  it("associates cannot see the dashboard; superadmin sees every store", async () => {
    assert.equal((await request(app).get("/api/dashboard/store").set(auth(ja))).status, 403);
    const all = await request(app).get("/api/dashboard/all").set(auth(sup));
    assert.equal(all.status, 200);
    assert.equal(all.body.stores.length, 2);
    assert.ok(all.body.totals.allTimeSales > 0);
  });

  it("purchases add stock through the ledger and record the supplier and cost", async () => {
    const before = await stockOf(jash, gp2);
    const res = await request(app).post("/api/purchases").set(auth(jm)).send({
      supplierName: "Test Tiles Supplier", supplierInvoiceNo: "SUP-88", purchaseDate: "2026-12-10",
      lines: [{ itemId: gp2, quantity: 10, unitCost: 30 }],
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.purchase.total, 300);
    assert.match(res.body.purchase.purchaseNo, /^PU-\d{5}$/);
    assert.equal(await stockOf(jash, gp2), before + 10);
  });

  it("associates cannot record purchases", async () => {
    const res = await request(app).post("/api/purchases").set(auth(ja)).send({
      supplierName: "Nope Supplier", purchaseDate: "2026-12-10", lines: [{ itemId: gp1, quantity: 1, unitCost: 1 }],
    });
    assert.equal(res.status, 403);
  });

  it("purchase requests are raised by the store manager and closed once handled", async () => {
    const created = await request(app).post("/api/purchase-requests").set(auth(jm)).send({ note: "Running low", lines: [{ itemId: gp3, quantity: 10 }] });
    assert.equal(created.status, 201);
    assert.equal(created.body.request.status, "open");
    const closed = await request(app).post(`/api/purchase-requests/${created.body.request.id}/close`).set(auth(jm)).send({});
    assert.equal(closed.body.request.status, "closed");
    assert.equal((await request(app).post(`/api/purchase-requests/${created.body.request.id}/close`).set(auth(jm)).send({})).status, 409);
  });

  it("invoices are filtered and visible only to their own store", async () => {
    const list = await request(app).get(`/api/invoices?customerId=${customer}`).set(auth(jm));
    assert.equal(list.status, 200);
    assert.ok(list.body.invoices.every((i: { customerId: string }) => i.customerId === customer));
    assert.equal((await request(app).get(`/api/invoices/${inv1}`).set(auth(rm))).status, 404);
    assert.equal((await request(app).get(`/api/invoices/${inv1}`).set(auth(ja))).status, 200);
  });

  it("invoice numbers are unique", async () => {
    const invoices = await Invoice.find({}).lean();
    const numbers = invoices.map((i) => i.invoiceNo);
    assert.equal(new Set(numbers).size, numbers.length);
  });

  it("stock ledger adds up to the current quantity everywhere, including the negative case", async () => {
    for (const row of await Stock.find().lean()) {
      const entries = await StockLedger.find({ storeId: row.storeId, itemId: row.itemId }).lean();
      const sum = Math.round(entries.reduce((t, e) => t + e.change, 0) * 1000) / 1000;
      assert.equal(sum, row.quantity, `stock mismatch ${row.storeId} ${row.itemId}`);
    }
  });

  it("customer ledger adds up to the balance", async () => {
    const entries = await CustomerLedger.find({ customerId: new mongoose.Types.ObjectId(customer) }).sort({ createdAt: 1, _id: 1 }).lean();
    const sum = Math.round(entries.reduce((t, e) => t + e.amount, 0) * 100) / 100;
    assert.equal(sum, 0);
    assert.equal(entries.at(-1)?.balanceAfter, 0);
  });

  it("every sale, cancellation, approval, purchase and payment is in the audit log", async () => {
    const actions = (await AuditLog.find().lean()).map((a) => a.action);
    for (const expected of ["invoice_created", "invoice_cancelled", "sale_approval_requested", "sale_approved", "sale_rejected", "purchase_recorded", "customer_payment", "purchase_request_created", "customer_created"]) {
      assert.ok(actions.includes(expected), `missing audit entry: ${expected}`);
    }
  });
});
