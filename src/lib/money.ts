/** Money in integer cents. */
export type Cents = number;

// Digits with optional comma grouping (US style) and optional decimals.
const US_NUMBER = /^(?:(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d*))?|\.(\d+))$/;

function splitDecimal(text: string): { whole: string; fraction: string } | null {
  const match = US_NUMBER.exec(text);
  if (!match) return null;
  return {
    whole: (match[1] ?? "0").replaceAll(",", ""),
    fraction: match[2] ?? match[3] ?? "",
  };
}

function toSafeNumber(value: bigint): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new RangeError(`value out of range: ${value}`);
  return result;
}

/** numerator / divisor, rounding halves away from zero. `divisor` must be positive. */
export function divHalfUp(numerator: bigint, divisor: bigint): number {
  const abs = numerator < 0n ? -numerator : numerator;
  const rounded = (abs * 2n + divisor) / (divisor * 2n);
  return toSafeNumber(numerator < 0n ? -rounded : rounded);
}

/** Quantity to integer thousandths, half-up beyond 3 decimals. */
export function toQtyMilli(qty: number | string): number {
  let text = String(qty).trim();
  // Tiny or huge numbers print in exponent notation.
  if (typeof qty === "number" && text.includes("e")) text = qty.toFixed(10);
  const negative = text.startsWith("-");
  const parts = splitDecimal(negative ? text.slice(1) : text);
  if (!parts) throw new RangeError(`invalid quantity: ${qty}`);
  const digits = BigInt(parts.whole + parts.fraction);
  const scaled = divHalfUp(digits * 1000n, 10n ** BigInt(parts.fraction.length));
  return negative && scaled !== 0 ? -scaled : scaled;
}

export function mulQty(qtyMilli: number, unitCents: Cents): Cents {
  return divHalfUp(BigInt(qtyMilli) * BigInt(unitCents), 1000n);
}

/** Percentage in basis points (10000 = 100%). */
export function applyBp(cents: Cents, bp: number): Cents {
  return divHalfUp(BigInt(cents) * BigInt(bp), 10000n);
}

export function addMarkup(cents: Cents, markupBp: number): Cents {
  return cents + applyBp(cents, markupBp);
}

/** Non-negative US money text ("$1,234.50") to cents; null if invalid. */
export function parseUSD(input: string): Cents | null {
  const parts = splitDecimal(input.trim().replace(/^\$\s*/, ""));
  if (!parts || parts.fraction.length > 2) return null;
  const cents = Number(BigInt(parts.whole + parts.fraction.padEnd(2, "0")));
  return Number.isSafeInteger(cents) ? cents : null;
}
