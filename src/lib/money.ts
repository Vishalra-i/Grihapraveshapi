// Money helpers. All amounts are rounded to 2 decimal places (paise).
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export type LineInput = {
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  // When set, used instead of discountPercent: a fixed rupee amount off the line.
  discountAmount?: number;
  gstRate: number;
  gstEnabled: boolean;
  priceIncludesGst: boolean;
  intraState: boolean;
};

export type LineAmounts = {
  grossAmount: number;
  discountAmount: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  taxAmount: number;
  lineTotal: number;
};

// Prices a single invoice line. With GST on and prices including GST, the tax is taken out of the price.
// With GST on and prices excluding GST, the tax is added. With GST off, the rate is ignored.
export function priceLine(input: LineInput): LineAmounts {
  const grossAmount = round2(input.quantity * input.unitPrice);
  const discountValue =
    input.discountAmount !== undefined
      ? round2(Math.min(input.discountAmount, grossAmount))
      : round2((grossAmount * input.discountPercent) / 100);
  const discountAmount = discountValue;
  const afterDiscount = round2(grossAmount - discountAmount);

  let taxableValue: number;
  let taxAmount: number;
  let lineTotal: number;

  if (!input.gstEnabled || input.gstRate === 0) {
    taxableValue = afterDiscount;
    taxAmount = 0;
    lineTotal = afterDiscount;
  } else if (input.priceIncludesGst) {
    taxableValue = round2(afterDiscount / (1 + input.gstRate / 100));
    taxAmount = round2(afterDiscount - taxableValue);
    lineTotal = afterDiscount;
  } else {
    taxableValue = afterDiscount;
    taxAmount = round2((afterDiscount * input.gstRate) / 100);
    lineTotal = round2(taxableValue + taxAmount);
  }

  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  if (taxAmount > 0) {
    if (input.intraState) {
      cgst = round2(taxAmount / 2);
      sgst = round2(taxAmount - cgst);
    } else {
      igst = taxAmount;
    }
  }

  return { grossAmount, discountAmount, taxableValue, cgst, sgst, igst, taxAmount, lineTotal };
}

// Financial year label for a date in India, e.g. 2026-27 for dates from April 2026 to March 2027.
// Amount in words for invoices, Indian style: "Rupees Two Thousand Three Hundred and Thirty Four and Paise Fifty Only".
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n]!;
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
}

function threeDigits(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  return [hundreds ? `${ONES[hundreds]} Hundred` : "", rest ? twoDigits(rest) : ""].filter(Boolean).join(" and ");
}

export function amountInWords(amount: number): string {
  const rounded = round2(Math.abs(amount));
  let rupees = Math.floor(rounded);
  const paise = Math.round((rounded - rupees) * 100);
  if (rupees === 0 && paise === 0) return "Rupees Zero Only";

  const parts: string[] = [];
  const crore = Math.floor(rupees / 10000000); rupees %= 10000000;
  const lakh = Math.floor(rupees / 100000); rupees %= 100000;
  const thousand = Math.floor(rupees / 1000); rupees %= 1000;
  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rupees) parts.push(threeDigits(rupees));

  let text = `Rupees ${parts.join(" ")}`.trim();
  if (paise) text += ` and Paise ${twoDigits(paise)}`;
  return `${text} Only`;
}

export function financialYear(date: Date): string {
  const ist = new Date(date.getTime() + 330 * 60 * 1000);
  const year = ist.getUTCFullYear();
  const startYear = ist.getUTCMonth() >= 3 ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

// Start of the current day, month or year in India time (UTC+5:30), as a real Date.
export function istStartOf(now: Date, unit: "day" | "month"): Date {
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth();
  const d = unit === "day" ? ist.getUTCDate() : 1;
  return new Date(Date.UTC(y, m, d) - 330 * 60 * 1000);
}
