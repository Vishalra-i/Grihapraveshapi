// All dates in the business are shown in India time.
export function formatIst(value: Date): string {
  return new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

export function formatIstDate(value: Date): string {
  return new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

// Inclusive date range from YYYY-MM-DD strings, in India time.
export function istDayRange(from?: string, to?: string): { $gte?: Date; $lte?: Date } {
  const range: { $gte?: Date; $lte?: Date } = {};
  if (from) range.$gte = new Date(`${from}T00:00:00.000+05:30`);
  if (to) range.$lte = new Date(`${to}T23:59:59.999+05:30`);
  return range;
}

// YYYY-MM-DD for a date, in India time.
export function istDateKey(value: Date): string {
  return new Date(value.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}
