import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { financialYear, istStartOf, priceLine, round2 } from "../src/lib/money.js";

const base = { quantity: 1, unitPrice: 118, discountPercent: 0, gstRate: 18, gstEnabled: true, priceIncludesGst: true, intraState: true };

describe("money rules", () => {
  it("rounds to paise", () => {
    assert.equal(round2(1.005), 1.01);
    assert.equal(round2(10.1 + 0.2), 10.3);
  });

  it("GST inclusive price: tax is taken out of the price, split CGST/SGST within the state", () => {
    const r = priceLine({ ...base, quantity: 2 });
    assert.equal(r.grossAmount, 236);
    assert.equal(r.taxableValue, 200);
    assert.equal(r.taxAmount, 36);
    assert.equal(r.cgst, 18);
    assert.equal(r.sgst, 18);
    assert.equal(r.igst, 0);
    assert.equal(r.lineTotal, 236);
  });

  it("applies discount before tax", () => {
    const r = priceLine({ ...base, discountPercent: 10 });
    assert.equal(r.discountAmount, 11.8);
    assert.equal(r.lineTotal, 106.2);
    assert.equal(r.taxableValue, 90);
    assert.equal(r.taxAmount, 16.2);
  });

  it("GST exclusive price: tax is added on top", () => {
    const r = priceLine({ ...base, unitPrice: 100, priceIncludesGst: false });
    assert.equal(r.taxableValue, 100);
    assert.equal(r.taxAmount, 18);
    assert.equal(r.lineTotal, 118);
  });

  it("inter-state sale uses IGST only", () => {
    const r = priceLine({ ...base, intraState: false });
    assert.equal(r.igst, 18);
    assert.equal(r.cgst, 0);
    assert.equal(r.sgst, 0);
  });

  it("GST off: no tax at all", () => {
    const r = priceLine({ ...base, gstEnabled: false });
    assert.equal(r.taxAmount, 0);
    assert.equal(r.lineTotal, 118);
  });

  it("zero-rated items carry no tax", () => {
    const r = priceLine({ ...base, gstRate: 0, unitPrice: 100 });
    assert.equal(r.taxAmount, 0);
    assert.equal(r.lineTotal, 100);
  });

  it("financial year runs April to March", () => {
    assert.equal(financialYear(new Date("2026-04-01T00:00:00Z")), "2026-27");
    assert.equal(financialYear(new Date("2027-02-15T00:00:00Z")), "2026-27");
    assert.equal(financialYear(new Date("2027-04-01T00:00:00Z")), "2027-28");
  });

  it("day and month boundaries use India time", () => {
    // 2026-12-10 20:00 UTC is 2026-12-11 01:30 IST
    const now = new Date("2026-12-10T20:00:00Z");
    assert.equal(istStartOf(now, "day").toISOString(), "2026-12-10T18:30:00.000Z");
    assert.equal(istStartOf(now, "month").toISOString(), "2026-11-30T18:30:00.000Z");
  });
});
