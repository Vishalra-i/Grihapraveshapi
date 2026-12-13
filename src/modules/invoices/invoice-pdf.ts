import { amountInWords } from "../../lib/money.js";
import { createPdf, drawTable, footer, header, keyValue, money, num, type PdfDoc } from "../../lib/pdf.js";
import { formatIst } from "../../lib/dates.js";

type StoreInfo = { name: string; address: string; phone: string; gstin: string; gstEnabled: boolean };
type Dated = { invoiceNo: string; createdAt: Date };

// A4 invoice. GST invoices show tax columns and the tax split. Non-GST invoices show the same layout without tax.
export function renderInvoicePdf(store: StoreInfo, inv: {
  invoiceNo: string; createdAt: Date; customerName: string; customerPhone: string; customerGstin: string;
  gstEnabled: boolean; isInterState: boolean; placeOfSupplyState: string; paymentMode: string; status: string;
  lines: { name: string; sku: string; hsnCode: string; quantity: number; unit: string; unitPrice: number; discountAmount: number; discountType?: string; discountValue?: number; taxableValue: number; gstRate: number; taxAmount: number; lineTotal: number }[];
  subtotal: number; discountTotal: number; taxTotal: number; cgstTotal: number; sgstTotal: number; igstTotal: number;
  roundOff: number; grandTotal: number; paidAmount: number; dueAmount: number; note: string; deliveryAddress?: string;
}): Promise<Buffer> {
  return createPdf((doc: PdfDoc) => {
    const title = store.gstEnabled ? "TAX INVOICE" : "INVOICE";
    header(doc, store, title, inv.status === "cancelled" ? "CANCELLED" : undefined);
    keyValue(doc, [
      ["Invoice no.", inv.invoiceNo],
      ["Date", formatIst(inv.createdAt)],
      ["Billed to", inv.customerName],
      ["Phone", inv.customerPhone],
      ["Customer GSTIN", inv.customerGstin],
      ["Deliver to", inv.deliveryAddress ?? ""],
      ["Place of supply", store.gstEnabled ? inv.placeOfSupplyState : ""],
      ["Payment", inv.paymentMode.toUpperCase()],
    ]);

    const columns = store.gstEnabled
      ? [
          { label: "#", width: 4, align: "center" as const },
          { label: "Item", width: 24 },
          { label: "HSN", width: 8 },
          { label: "Qty", width: 7, align: "right" as const },
          { label: "Rate", width: 9, align: "right" as const },
          { label: "Disc", width: 8, align: "right" as const },
          { label: "Taxable", width: 10, align: "right" as const },
          { label: "GST", width: 7, align: "right" as const },
          { label: "Tax", width: 9, align: "right" as const },
          { label: "Amount", width: 10, align: "right" as const },
        ]
      : [
          { label: "#", width: 5, align: "center" as const },
          { label: "Item", width: 40 },
          { label: "Qty", width: 10, align: "right" as const },
          { label: "Rate", width: 14, align: "right" as const },
          { label: "Discount", width: 14, align: "right" as const },
          { label: "Amount", width: 17, align: "right" as const },
        ];

    const rows = inv.lines.map((l, i) => {
      const discount = l.discountType === "amount" ? money(l.discountAmount) : l.discountAmount > 0 ? `${num(l.discountValue ?? 0)}%` : "-";
      const item = `${l.name}\n${l.sku}`;
      if (store.gstEnabled) {
        return [String(i + 1), item, l.hsnCode || "-", `${num(l.quantity)} ${l.unit}`, money(l.unitPrice), discount, money(l.taxableValue), `${l.gstRate}%`, money(l.taxAmount), money(l.lineTotal)];
      }
      return [String(i + 1), item, `${num(l.quantity)} ${l.unit}`, money(l.unitPrice), discount, money(l.lineTotal)];
    });
    drawTable(doc, columns, rows);

    // Totals
    const totals: [string, string][] = [["Subtotal", money(inv.subtotal)]];
    if (inv.discountTotal > 0) totals.push(["Discount", `- ${money(inv.discountTotal)}`]);
    if (store.gstEnabled && !inv.isInterState) {
      totals.push(["CGST", money(inv.cgstTotal)], ["SGST", money(inv.sgstTotal)]);
    }
    if (store.gstEnabled && inv.isInterState) totals.push(["IGST", money(inv.igstTotal)]);
    if (inv.roundOff !== 0) totals.push(["Round off", `${inv.roundOff > 0 ? "+" : ""}${money(inv.roundOff)}`]);
    totals.push(["Total", money(inv.grandTotal)], ["Paid", money(inv.paidAmount)]);
    if (inv.dueAmount > 0) totals.push(["Due", money(inv.dueAmount)]);

    const x = doc.page.width - doc.page.margins.right - 200;
    totals.forEach(([label, value], i) => {
      const last = label === "Total";
      doc.font(last ? "bold" : "regular").fontSize(last ? 11 : 9.5).fillColor("#1E2126");
      doc.text(label, x, doc.y, { width: 100 });
      doc.text(value, x + 100, doc.y - (last ? 13 : 12), { width: 100, align: "right" });
      if (i < totals.length - 1) doc.moveDown(0.2);
    });
    doc.moveDown(1);
    doc.x = doc.page.margins.left;
    doc.font("bold").fontSize(9.5).text("Amount in words: ", { continued: true }).font("regular").text(amountInWords(inv.grandTotal));
    if (inv.note) {
      doc.moveDown(0.5);
      doc.font("regular").fontSize(9).text(`Note: ${inv.note}`);
    }
    doc.moveDown(1.5);
    doc.x = doc.page.margins.left;
    doc.font("regular").fontSize(8).fillColor("#4a4e54").text("This is a computer generated invoice.", { align: "left" });
    footer(doc, store.name);
  });
}
