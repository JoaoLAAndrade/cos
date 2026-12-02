import { applyBp, type Cents } from "../money";

export type InvoiceKind = "deposit" | "final" | "change_order";
export type InvoiceStatus = "draft" | "sent" | "partially_paid" | "paid" | "void";

function wholeCents(value: number, name: string): number {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${name} must be whole cents: ${value}`);
  return value;
}

function nonNegative(value: number, name: string): number {
  if (wholeCents(value, name) < 0) throw new RangeError(`${name} cannot be negative: ${value}`);
  return value;
}

export function depositAmount(contractTotalCents: Cents, depositBp: number): Cents {
  if (depositBp < 0 || depositBp > 10000) throw new RangeError(`depositBp out of range: ${depositBp}`);
  return applyBp(nonNegative(contractTotalCents, "contractTotalCents"), depositBp);
}

/** What is left of the original contract after the deposit. */
export function finalAmount(contractTotalCents: Cents, depositCents: Cents): Cents {
  const rest = wholeCents(contractTotalCents, "contractTotalCents") - nonNegative(depositCents, "depositCents");
  return nonNegative(rest, "final amount");
}

/** Same rule as the set_invoice_status trigger in the database. */
export function invoiceStatus(i: {
  totalCents: Cents;
  paidCents: Cents;
  voided: boolean;
  sent: boolean;
}): InvoiceStatus {
  if (i.voided) return "void";
  if (i.paidCents > 0) return i.paidCents >= i.totalCents ? "paid" : "partially_paid";
  return i.sent ? "sent" : "draft";
}

export function validatePayment(
  balanceCents: Cents,
  amountCents: Cents,
): { ok: true } | { ok: false; reason: "non_positive" | "exceeds_balance" } {
  wholeCents(balanceCents, "balanceCents");
  if (wholeCents(amountCents, "amountCents") <= 0) return { ok: false, reason: "non_positive" };
  if (amountCents > balanceCents) return { ok: false, reason: "exceeds_balance" };
  return { ok: true };
}
