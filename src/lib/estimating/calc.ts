import { addMarkup, applyBp, divHalfUp, mulQty, toQtyMilli, type Cents } from "../money";

export type QtyMode = "area_with_waste" | "area" | "manual";

// All quantity math runs on integer thousandths (numeric(12,3) in the database).

function nonNegative(value: number, name: string): number {
  if (value < 0) throw new RangeError(`${name} cannot be negative: ${value}`);
  return value;
}

function toMilli(value: number, name: string): number {
  return toQtyMilli(nonNegative(value, name));
}

/** Informed sq ft wins; otherwise length x width; incomplete input is 0. */
export function areaSqft(a: {
  lengthFt: number | null;
  widthFt: number | null;
  sqft: number | null;
}): number {
  if (a.sqft !== null) return toMilli(a.sqft, "sqft") / 1000;
  if (a.lengthFt === null || a.widthFt === null) return 0;
  // Milli x milli / 1000 = milli, the same half-up product as quantity x price.
  return mulQty(toMilli(a.lengthFt, "lengthFt"), toMilli(a.widthFt, "widthFt")) / 1000;
}

/**
 * Quantity of a line, in the line unit. With a coverage, area modes return whole
 * units (boxes) rounded up. A manual quantity is already in the line unit.
 */
export function lineQuantity(i: {
  qtyMode: QtyMode;
  manualQty: number | null;
  areaSqft: number;
  wasteBp: number;
  coverageSqftPerUnit: number | null;
}): number {
  if (i.qtyMode === "manual") return toMilli(i.manualQty ?? 0, "manualQty") / 1000;

  const areaMilli = toMilli(i.areaSqft, "areaSqft");
  const wasteBp = i.qtyMode === "area_with_waste" ? nonNegative(i.wasteBp, "wasteBp") : 0;
  if (i.coverageSqftPerUnit === null) return (areaMilli + applyBp(areaMilli, wasteBp)) / 1000;

  const coverageMilli = toMilli(i.coverageSqftPerUnit, "coverageSqftPerUnit");
  if (coverageMilli === 0) throw new RangeError("coverageSqftPerUnit must be positive");
  // Ceil from the exact area with waste: rounding it first could drop a box.
  const needed = BigInt(areaMilli) * BigInt(10000 + wasteBp);
  const perUnit = BigInt(coverageMilli) * 10000n;
  return Number((needed + perUnit - 1n) / perUnit);
}

export function priceLine(i: { qty: number; unitCostCents: Cents; markupBp: number }): {
  unitPriceCents: Cents;
  costCents: Cents;
  priceCents: Cents;
} {
  const qtyMilli = toQtyMilli(i.qty);
  const unitPriceCents = addMarkup(i.unitCostCents, i.markupBp);
  return {
    unitPriceCents,
    costCents: mulQty(qtyMilli, i.unitCostCents),
    priceCents: mulQty(qtyMilli, unitPriceCents),
  };
}

/** `taxBp` null means sales tax is off. Margin is profit over price, before tax. */
export function estimateTotals(
  lines: { costCents: Cents; priceCents: Cents; taxable: boolean }[],
  taxBp: number | null,
): {
  costCents: Cents;
  priceCents: Cents;
  taxableCents: Cents;
  taxCents: Cents;
  totalCents: Cents;
  grossProfitCents: Cents;
  marginBp: number;
} {
  let costCents = 0;
  let priceCents = 0;
  let taxableCents = 0;
  for (const line of lines) {
    costCents += line.costCents;
    priceCents += line.priceCents;
    if (line.taxable) taxableCents += line.priceCents;
  }
  const taxCents = taxBp === null ? 0 : applyBp(taxableCents, taxBp);
  const grossProfitCents = priceCents - costCents;
  return {
    costCents,
    priceCents,
    taxableCents,
    taxCents,
    totalCents: priceCents + taxCents,
    grossProfitCents,
    marginBp: priceCents > 0 ? divHalfUp(BigInt(grossProfitCents) * 10000n, BigInt(priceCents)) : 0,
  };
}
