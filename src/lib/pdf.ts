import path from "node:path";
import PDFDocument from "pdfkit";
import { amountInWords, round2 } from "./money.js";

// DejaVu Sans is bundled so the rupee symbol prints correctly. The built-in PDF fonts do not include it.
const FONT_REGULAR = path.resolve(process.cwd(), "assets/fonts/DejaVuSans.ttf");
const FONT_BOLD = path.resolve(process.cwd(), "assets/fonts/DejaVuSans-Bold.ttf");

export type PdfDoc = InstanceType<typeof PDFDocument>;

export function createPdf(draw: (doc: PdfDoc) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true, info: { Producer: "Griha Pravesh" } });
    doc.registerFont("regular", FONT_REGULAR);
    doc.registerFont("bold", FONT_BOLD);
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    try {
      draw(doc);
      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}

export function money(value: number): string {
  const rounded = round2(value);
  return `₹${rounded.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function num(value: number): string {
  return String(Number(value.toFixed(3)));
}

const usableWidth = (doc: PdfDoc) => doc.page.width - doc.page.margins.left - doc.page.margins.right;

export type Column = { label: string; width: number; align?: "left" | "right" | "center" };

// Draws a table and starts a new page when the next row will not fit.
export function drawTable(doc: PdfDoc, columns: Column[], rows: string[][], options: { boldLastRow?: boolean } = {}) {
  const left = doc.page.margins.left;
  const bottomLimit = doc.page.height - doc.page.margins.bottom - 30;
  const total = columns.reduce((t, c) => t + c.width, 0);
  const scale = usableWidth(doc) / total;
  const widths = columns.map((c) => c.width * scale);

  const drawHeader = (y: number) => {
    doc.roundedRect(left, y - 5, usableWidth(doc), 23, 5).fill("#EAF1FF");
    doc.font("bold").fontSize(8).fillColor("#172B4D");
    let x = left;
    columns.forEach((c, i) => {
      doc.text(c.label, x + 2, y + 1, { width: widths[i]! - 6, align: c.align ?? "left" });
      x += widths[i]!;
    });
    return y + 24;
  };

  let y = drawHeader(doc.y);
  rows.forEach((row, rowIndex) => {
    doc.font(options.boldLastRow && rowIndex === rows.length - 1 ? "bold" : "regular").fontSize(8.5).fillColor("#1E293B");
    const heights = row.map((cell, i) => doc.heightOfString(cell, { width: widths[i]! - 6 }));
    const rowHeight = Math.max(15, ...heights) + 2;
    if (y + rowHeight > bottomLimit) {
      doc.addPage();
      y = drawHeader(doc.page.margins.top + 2);
      doc.font(options.boldLastRow && rowIndex === rows.length - 1 ? "bold" : "regular").fontSize(8.5).fillColor("#1E293B");
    }
    if (rowIndex % 2 === 1) {
      doc.rect(left, y - 3, usableWidth(doc), rowHeight + 3).fill("#F8FAFC");
    }
    let x = left;
    row.forEach((cell, i) => {
      doc.font(options.boldLastRow && rowIndex === rows.length - 1 ? "bold" : "regular").fontSize(8.5).fillColor("#1E293B");
      doc.text(cell, x + 2, y, { width: widths[i]! - 6, align: columns[i]!.align ?? "left" });
      x += widths[i]!;
    });
    doc.moveTo(left, y + rowHeight).lineTo(left + usableWidth(doc), y + rowHeight)
      .strokeColor("#E2E8F0").lineWidth(0.35).stroke();
    y += rowHeight + 5;
  });
  doc.x = left;
  doc.y = y + 4;
  return doc;
}

// Starts a section heading at the left margin, whatever was drawn last.
export function section(doc: PdfDoc, title: string) {
  doc.x = doc.page.margins.left;
  doc.moveDown(0.3);
  doc.font("bold").fontSize(10).fillColor("#1E2126").text(title, doc.page.margins.left, doc.y, { width: usableWidth(doc) });
  doc.moveDown(0.3);
}

export function paragraph(doc: PdfDoc, text: string, size = 8) {
  doc.x = doc.page.margins.left;
  doc.font("regular").fontSize(size).fillColor("#4a4e54").text(text, doc.page.margins.left, doc.y, { width: usableWidth(doc) });
}

export function header(doc: PdfDoc, store: { name: string; address: string; phone: string; gstin: string }, title: string, subtitle?: string) {
  doc.font("bold").fontSize(16).fillColor("#1E2126").text(store.name, { align: "left" });
  doc.font("regular").fontSize(9).fillColor("#4a4e54");
  if (store.address) doc.text(store.address);
  const contact = [store.phone ? `Phone ${store.phone}` : "", store.gstin ? `GSTIN ${store.gstin}` : ""].filter(Boolean).join("   ");
  if (contact) doc.text(contact);
  doc.moveDown(0.6);
  doc.font("bold").fontSize(13).fillColor("#1E2126").text(title, { align: "left" });
  if (subtitle) doc.font("regular").fontSize(9).fillColor("#4a4e54").text(subtitle);
  doc.moveDown(0.6);
  doc.fillColor("#1E2126");
}

export function keyValue(doc: PdfDoc, pairs: [string, string][], left = true) {
  doc.font("regular").fontSize(9.5).fillColor("#1E2126");
  pairs.forEach(([label, value]) => {
    if (!value) return;
    doc.font("bold").text(`${label}: `, { continued: true }).font("regular").text(value);
  });
  if (!left) doc.moveDown(0);
  doc.moveDown(0.5);
}

export function footer(doc: PdfDoc, text: string) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    // Writing inside the bottom margin would make pdfkit start a new page, so the margin is lifted while the footer is drawn.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font("regular").fontSize(8).fillColor("#8A8D91");
    doc.text(`${text}   |   Page ${i + 1} of ${range.count}`, 40, doc.page.height - 30, { width: usableWidth(doc), align: "center", lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
}

export { amountInWords };
