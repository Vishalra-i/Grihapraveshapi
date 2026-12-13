import { createPdf, drawTable, footer, header, keyValue, money, num, paragraph, section, type PdfDoc } from "../../lib/pdf.js";
import { formatIstDate, formatIst } from "../../lib/dates.js";

type Store = { name: string; address: string; phone: string; gstin: string };

export function renderSalesReportPdf(store: Store, report: Awaited<ReturnType<typeof import("./reports.service.js")["salesReport"]>>): Promise<Buffer> {
  return createPdf((doc: PdfDoc) => {
    const period = report.period.from || report.period.to ? `${report.period.from ?? "start"} to ${report.period.to ?? "today"}` : "All dates";
    header(doc, store, "SALES REPORT", `${period}  ·  grouped by ${report.groupBy}  ·  ${report.cancelledInvoices} cancelled invoice(s) excluded`);
    const byItem = report.groupBy === "item" || report.groupBy === "category";
    const columns = byItem
      ? [
          { label: report.groupBy === "item" ? "Item" : "Category", width: 30 },
          { label: "Qty", width: 9, align: "right" as const },
          { label: "Gross", width: 12, align: "right" as const },
          { label: "Discount", width: 11, align: "right" as const },
          { label: "Tax", width: 10, align: "right" as const },
          { label: "Total", width: 12, align: "right" as const },
        ]
      : [
          { label: report.groupBy === "day" ? "Date" : report.groupBy === "payment" ? "Payment" : "Customer", width: 30 },
          { label: "Bills", width: 7, align: "right" as const },
          { label: "Discount", width: 11, align: "right" as const },
          { label: "Tax", width: 10, align: "right" as const },
          { label: "Total", width: 13, align: "right" as const },
          { label: "Paid", width: 12, align: "right" as const },
          { label: "Due", width: 11, align: "right" as const },
        ];
    const rows = report.rows.map((r) => (byItem
      ? [r.label, num(r.quantity), money(r.gross), money(r.discount), money(r.tax), money(r.total)]
      : [r.label, String(r.invoices), money(r.discount), money(r.tax), money(r.total), money(r.paid), money(r.due)]));
    const t = report.totals;
    rows.push(byItem
      ? ["Total", "", money(t.gross), money(t.discount), money(t.tax), money(t.total)]
      : ["Total", String(t.invoices), money(t.discount), money(t.tax), money(t.total), money(t.paid), money(t.due)]);
    drawTable(doc, columns, rows, { boldLastRow: true });
    doc.moveDown(0.5);
    paragraph(doc, report.note);
    footer(doc, store.name);
  });
}

export function renderStockReportPdf(store: Store, report: Awaited<ReturnType<typeof import("./reports.service.js")["stockReport"]>>): Promise<Buffer> {
  return createPdf((doc: PdfDoc) => {
    header(doc, store, "STOCK REPORT", `As on ${formatIst(new Date())}  ·  ${report.totals.items} items  ·  ${report.totals.lowStock} low`);
    const cost = report.canSeeCost;
    const columns = [
      { label: "SKU", width: 12 },
      { label: "Item", width: 28 },
      { label: "Qty", width: 10, align: "right" as const },
      { label: "Low at", width: 9, align: "right" as const },
      { label: "Sale price", width: 11, align: "right" as const },
      { label: "Sale value", width: 12, align: "right" as const },
      ...(cost ? [{ label: "Cost value", width: 12, align: "right" as const }] : []),
    ];
    const rows = report.rows.map((r) => {
      const base = [String(r.sku), String(r.name), `${num(Number(r.quantity))} ${r.unit}${r.isLow ? " (low)" : ""}`, num(Number(r.lowStockLevel)), money(Number(r.salePrice)), money(Number(r.saleValue))];
      return cost ? [...base, money(Number(r.costValue))] : base;
    });
    const totalRow: string[] = ["Total", "", "", "", "", money(report.totals.saleValue ?? 0)];
    if (cost) totalRow.push(money(report.totals.costValue ?? 0));
    rows.push(totalRow);
    drawTable(doc, columns, rows, { boldLastRow: true });
    if (!cost) {
      doc.moveDown(0.5);
      paragraph(doc, "Cost values are shown to the superadmin only.");
    }
    footer(doc, store.name);
  });
}

export function renderStatementPdf(statement: Awaited<ReturnType<typeof import("../reports/reports.service.js")["customerStatement"]>>): Promise<Buffer> {
  return createPdf((doc: PdfDoc) => {
    const s = statement.store;
    header(doc, s, "CUSTOMER STATEMENT", statement.period.from || statement.period.to ? `Period: ${statement.period.from ?? "start"} to ${statement.period.to ?? "today"}` : "Statement of account");
    keyValue(doc, [
      ["Customer", statement.customer.name],
      ["Phone", statement.customer.phone],
      ["GSTIN", statement.customer.gstin],
      ["Credit limit", statement.customer.creditLimit > 0 ? money(statement.customer.creditLimit) : "No limit"],
    ]);

    const sum = statement.summary;
    section(doc, "Summary");
    doc.font("regular").fontSize(9.5);
    doc.x = doc.page.margins.left;
    const summaryRows: [string, string][] = [
      ["Opening balance", money(sum.openingBalance)],
      ["Cash purchases", money(sum.cashPurchases)],
      ["Credit purchases", money(sum.creditPurchases)],
      ["Payments received", money(sum.payments)],
      ["Closing balance (owed)", money(sum.closingBalance)],
    ];
    summaryRows.forEach(([label, value]) => {
      doc.text(label, 40, doc.y, { continued: false, width: 260 });
      doc.text(value, 300, doc.y - 12, { width: 255, align: "right" });
    });
    doc.moveDown(1);

    section(doc, "Purchases");
    if (statement.purchases.length === 0) {
      doc.x = doc.page.margins.left;
      doc.font("regular").fontSize(9).text("No purchases in this period.");
    } else {
      drawTable(doc, [
        { label: "Date", width: 10 },
        { label: "Invoice", width: 17 },
        { label: "Items", width: 33 },
        { label: "Mode", width: 8 },
        { label: "Total", width: 11, align: "right" },
        { label: "Paid", width: 11, align: "right" },
        { label: "Due", width: 10, align: "right" },
      ], statement.purchases.map((p) => [
        formatIstDate(p.date),
        p.invoiceNo + (p.status === "cancelled" ? " (cancelled)" : ""),
        p.items,
        p.paymentMode.toUpperCase(),
        money(p.total),
        money(p.paid),
        money(p.due),
      ]));
    }

    section(doc, "Credit account");
    if (statement.ledger.length === 0) {
      doc.x = doc.page.margins.left;
      doc.font("regular").fontSize(9).text("No credit movements in this period.");
    } else {
      drawTable(doc, [
        { label: "Date", width: 12 },
        { label: "Type", width: 13 },
        { label: "Reference", width: 22 },
        { label: "Amount", width: 15, align: "right" },
        { label: "Balance", width: 18, align: "right" },
      ], statement.ledger.map((e) => [
        formatIstDate(e.date),
        e.type === "sale" ? "Credit sale" : e.type === "payment" ? "Payment" : "Adjustment",
        e.reference,
        `${e.amount > 0 ? "+" : ""}${money(e.amount)}`,
        money(e.balanceAfter),
      ]));
    }
    doc.moveDown(0.5);
    paragraph(doc, "Amounts in the credit account are what the customer owes. Positive amounts increase the balance; payments reduce it.");
    footer(doc, s.name);
  });
}
