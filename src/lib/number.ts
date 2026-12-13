// Quantities support up to 3 decimal places (e.g. 0.5 box, 12.25 sq ft).
export function roundQty(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export const MAX_QTY = 1_000_000;
