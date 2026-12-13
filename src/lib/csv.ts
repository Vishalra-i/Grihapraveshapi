// Escapes one CSV cell. Cells starting with = + - @ are prefixed with ' so spreadsheets do not run them as formulas.
function escapeCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(escapeCell).join(","), ...rows.map((row) => row.map(escapeCell).join(","))];
  // Byte order mark so Excel reads UTF-8 (₹, names) correctly.
  return `\uFEFF${lines.join("\r\n")}`;
}
