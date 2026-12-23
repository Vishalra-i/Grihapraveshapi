import { amountInWords } from "../../lib/money.js";
import { createPdf, drawTable, footer, money, num, type PdfDoc } from "../../lib/pdf.js";
import { formatIst } from "../../lib/dates.js";

type StoreInfo = { name: string; address: string; phone: string; gstin: string; gstEnabled: boolean };

type InvoiceData = {
  invoiceNo: string; createdAt: Date; customerName: string; customerPhone: string; customerGstin: string;
  gstEnabled: boolean; isInterState: boolean; placeOfSupplyState: string; paymentMode: string; status: string;
  lines: { name: string; sku: string; hsnCode: string; quantity: number; unit: string; unitPrice: number; grossAmount: number; discountAmount: number; discountType?: string; discountValue?: number; taxableValue: number; gstRate: number; taxAmount: number; lineTotal: number }[];
  subtotal: number; discountTotal: number; taxTotal: number; cgstTotal: number; sgstTotal: number; igstTotal: number;
  roundOff: number; grandTotal: number; paidAmount: number; dueAmount: number; note: string; deliveryAddress?: string;
};

type InfoField = [string, string];

function drawInfoPanel(doc: PdfDoc, x: number, y: number, width: number, title: string, fields: InfoField[]): number {
  const innerWidth = width - 28;
  const rows = fields.filter(([, value]) => Boolean(value)).map(([label, value]) => {
    doc.font("regular").fontSize(9);
    const valueHeight = Math.max(10, doc.heightOfString(value, { width: innerWidth }));
    return { label, value, height: valueHeight };
  });
  const panelHeight = 36 + rows.reduce((total, row) => total + 12 + row.height + 7, 0);

  doc.roundedRect(x, y, width, panelHeight, 8).fillAndStroke("#F8FAFC", "#E2E8F0");
  doc.font("bold").fontSize(8).fillColor("#3B6FD8")
    .text(title.toUpperCase(), x + 14, y + 12, { width: innerWidth });
  let cursor = y + 30;

  rows.forEach((row) => {
    doc.font("bold").fontSize(7).fillColor("#64748B")
      .text(row.label.toUpperCase(), x + 14, cursor, { width: innerWidth });
    cursor += 9;
    doc.font("regular").fontSize(9).fillColor("#1E293B")
      .text(row.value, x + 14, cursor, { width: innerWidth });
    cursor += row.height + 10;
  });
  return y + panelHeight;
}

function drawTotals(doc: PdfDoc, invoice: InvoiceData, left: number, width: number) {
  const rows: { label: string; value: string; emphasis?: boolean; muted?: boolean }[] = [
    // Subtotal is before discount: the sum of the line gross amounts.
    { label: "Subtotal", value: money(invoice.lines.reduce((t, l) => t + l.grossAmount, 0)) },
  ];
  if (invoice.discountTotal > 0) rows.push({ label: "Discount", value: `− ${money(invoice.discountTotal)}`, muted: true });
  if (invoice.gstEnabled && !invoice.isInterState) {
    rows.push({ label: "CGST", value: money(invoice.cgstTotal) }, { label: "SGST", value: money(invoice.sgstTotal) });
  }
  if (invoice.gstEnabled && invoice.isInterState) rows.push({ label: "IGST", value: money(invoice.igstTotal) });
  if (invoice.roundOff !== 0) rows.push({ label: "Round off", value: `${invoice.roundOff > 0 ? "+" : ""}${money(invoice.roundOff)}` });
  rows.push(
    { label: "Grand total", value: money(invoice.grandTotal), emphasis: true },
    { label: "Amount received", value: money(invoice.paidAmount) },
  );
  if (invoice.dueAmount > 0) rows.push({ label: "Balance due", value: money(invoice.dueAmount), muted: true });

  const boxWidth = 230;
  const rowHeight = 19;
  const boxHeight = 24 + rows.length * rowHeight + 10;
  let y = doc.y + 12;
  const bottomLimit = doc.page.height - doc.page.margins.bottom - 46;
  if (y + boxHeight > bottomLimit) {
    doc.addPage();
    doc.font("bold").fontSize(10).fillColor("#172B4D")
      .text(`INVOICE SUMMARY · ${invoice.invoiceNo}`, left, doc.page.margins.top, { width });
    y = doc.y + 9;
  }
  const x = left + width - boxWidth;
  doc.roundedRect(x, y, boxWidth, boxHeight, 8).fillAndStroke("#FFFFFF", "#DCE4EF");

  let cursor = y + 12;
  rows.forEach((row) => {
    if (row.emphasis) {
      doc.roundedRect(x + 7, cursor - 4, boxWidth - 14, 25, 5).fill("#172B4D");
      doc.font("bold").fontSize(10).fillColor("#FFFFFF")
        .text(row.label, x + 15, cursor + 2, { width: 112 });
      doc.font("bold").fontSize(10).fillColor("#FFFFFF")
        .text(row.value, x + 127, cursor + 2, { width: 88, align: "right" });
      cursor += 27;
    } else {
      const color = row.muted ? "#A46712" : "#475569";
      doc.font(row.muted ? "bold" : "regular").fontSize(8.5).fillColor(color)
        .text(row.label, x + 14, cursor, { width: 112 });
      doc.font(row.muted ? "bold" : "regular").fontSize(8.5).fillColor("#1E293B")
        .text(row.value, x + 126, cursor, { width: 90, align: "right" });
      cursor += rowHeight;
    }
  });
  doc.x = left;
  doc.y = y + boxHeight + 15;
}

export function renderInvoicePdf(store: StoreInfo, inv: InvoiceData): Promise<Buffer> {
  return createPdf((doc: PdfDoc) => {
    const pageWidth = doc.page.width;
    const left = doc.page.margins.left;
    const width = pageWidth - left - doc.page.margins.right;
    const title = store.gstEnabled ? "TAX INVOICE" : "INVOICE";
    const status = inv.status === "cancelled" ? "CANCELLED" : "ORIGINAL FOR RECIPIENT";

    // Branded document header.
    doc.rect(0, 0, pageWidth, 108).fill("#172B4D");
    doc.font("bold").fontSize(18).fillColor("#FFFFFF")
      .text(store.name, left, 20, { width: width - 150 });
    doc.font("regular").fontSize(8).fillColor("#D7E2F2");
    if (store.address) doc.text(store.address, left, 47, { width: width - 150, height: 22, ellipsis: true });
    const contact = [store.phone ? `Phone ${store.phone}` : "", store.gstin ? `GSTIN ${store.gstin}` : ""].filter(Boolean).join("   ·   ");
    if (contact) doc.text(contact, left, 73, { width: width - 150 });
    doc.font("bold").fontSize(12).fillColor("#FFFFFF")
      .text(title, pageWidth - doc.page.margins.right - 140, 30, { width: 140, align: "right" });
    doc.font("bold").fontSize(7.5).fillColor(inv.status === "cancelled" ? "#FECACA" : "#C8D8EF")
      .text(status, pageWidth - doc.page.margins.right - 140, 51, { width: 140, align: "right" });
    doc.font("regular").fontSize(7).fillColor("#D7E2F2")
      .text("COMPUTER GENERATED DOCUMENT", pageWidth - doc.page.margins.right - 170, 78, { width: 170, align: "right" });

    const panelY = 124;
    const gap = 12;
    const panelWidth = (width - gap) / 2;
    const leftBottom = drawInfoPanel(doc, left, panelY, panelWidth, "Invoice details", [
      ["Invoice number", inv.invoiceNo],
      ["Invoice date", formatIst(inv.createdAt)],
      ["Payment mode", inv.paymentMode.toUpperCase()],
      ["Place of supply", store.gstEnabled ? inv.placeOfSupplyState : ""],
    ]);
    const rightBottom = drawInfoPanel(doc, left + panelWidth + gap, panelY, panelWidth, "Bill to", [
      ["Customer name", inv.customerName],
      ["Phone", inv.customerPhone],
      ["Customer GSTIN", inv.customerGstin],
      ["Delivery address", inv.deliveryAddress ?? ""],
    ]);
    doc.x = left;
    doc.y = Math.max(leftBottom, rightBottom) + 17;

    doc.font("bold").fontSize(9).fillColor("#172B4D")
      .text("ITEM DETAILS", left, doc.y, { width });
    doc.moveDown(0.55);

    const columns = store.gstEnabled
      ? [
          { label: "#", width: 4, align: "center" as const },
          { label: "Item / SKU", width: 22 },
          { label: "HSN", width: 8 },
          { label: "Qty", width: 8, align: "right" as const },
          { label: "Rate", width: 10, align: "right" as const },
          { label: "Disc.", width: 8, align: "right" as const },
          { label: "Taxable", width: 11, align: "right" as const },
          { label: "GST", width: 7, align: "right" as const },
          { label: "Tax", width: 10, align: "right" as const },
          { label: "Amount", width: 12, align: "right" as const },
        ]
      : [
          { label: "#", width: 5, align: "center" as const },
          { label: "Item / SKU", width: 38 },
          { label: "Qty", width: 10, align: "right" as const },
          { label: "Rate", width: 14, align: "right" as const },
          { label: "Discount", width: 14, align: "right" as const },
          { label: "Amount", width: 19, align: "right" as const },
        ];

    const rows = inv.lines.map((line, index) => {
      // Amount discounts are per box, so the column shows the per-box amount, not the line total.
      const discount = line.discountType === "amount"
        ? `${money(line.discountValue ?? 0)}/box`
        : line.discountAmount > 0 ? `${num(line.discountValue ?? 0)}%` : "—";
      const item = `${line.name}\nSKU: ${line.sku}`;
      if (store.gstEnabled) {
        return [
          String(index + 1), item, line.hsnCode || "—", `${num(line.quantity)} ${line.unit}`,
          money(line.unitPrice), discount, money(line.taxableValue), `${line.gstRate}%`,
          money(line.taxAmount), money(line.lineTotal),
        ];
      }
      return [String(index + 1), item, `${num(line.quantity)} ${line.unit}`, money(line.unitPrice), discount, money(line.lineTotal)];
    });
    drawTable(doc, columns, rows);

    drawTotals(doc, inv, left, width);

    doc.x = left;
    doc.font("bold").fontSize(8).fillColor("#172B4D")
      .text("AMOUNT IN WORDS", left, doc.y, { width });
    doc.moveDown(0.25);
    doc.font("regular").fontSize(8.5).fillColor("#475569")
      .text(amountInWords(inv.grandTotal), left, doc.y, { width });
    if (inv.note) {
      doc.moveDown(0.8);
      doc.font("bold").fontSize(8).fillColor("#172B4D").text("NOTE", left, doc.y, { width });
      doc.moveDown(0.2);
      doc.font("regular").fontSize(8).fillColor("#475569").text(inv.note, left, doc.y, { width });
    }

    doc.moveDown(1.5);
    doc.x = left;
    doc.font("regular").fontSize(7.5).fillColor("#64748B")
      .text("Thank you for your business. Please retain this document for your records.", { width, align: "left" });
    footer(doc, store.name);
  });
}
