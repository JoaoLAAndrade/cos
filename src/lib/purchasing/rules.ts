import { type Cents, mulQty, toQtyMilli } from "../money";

/** Quantity times unit cost; the database checks the same amount. */
export function poLineAmount(qty: number | string, unitCostCents: Cents): Cents {
  return mulQty(toQtyMilli(qty), unitCostCents);
}

export function poTotals(lines: readonly { amountCents: Cents }[]): { totalCents: Cents } {
  return { totalCents: lines.reduce((sum, l) => sum + l.amountCents, 0) };
}

/** What is left to bill on the order; negative when the bills went past it. */
export function poBalance(poTotalCents: Cents, billedCents: Cents): Cents {
  return poTotalCents - billedCents;
}
