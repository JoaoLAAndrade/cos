// Bills to pay (spec §7.4). These give the friendly message; the guarantee is the
// database (triggers on public.bill_payments).
import type { Cents } from "../money";
import type { payBlockReason } from "../compliance/status";

export type BillStatus = "submitted" | "approved" | "rejected" | "partially_paid" | "paid" | "void";

export function billStatusAfter(amountCents: Cents, paidCents: Cents): "approved" | "partially_paid" | "paid" {
  if (paidCents >= amountCents) return "paid";
  return paidCents > 0 ? "partially_paid" : "approved";
}

export function validateBillPayment(
  bill: { status: BillStatus; amountCents: Cents; paidCents: Cents },
  amountCents: Cents,
  payBlock: ReturnType<typeof payBlockReason>,
): "ok" | "not_approved" | "over_balance" | "no_w9" | "coi_expired" {
  if (bill.status !== "approved" && bill.status !== "partially_paid") return "not_approved";
  if (amountCents > bill.amountCents - bill.paidCents) return "over_balance";
  return payBlock ?? "ok";
}

/** A warning, never a block: `billsCents` is what the live bills of the order add up to. */
export const poOverbilled = (poTotalCents: Cents, billsCents: Cents) => billsCents > poTotalCents;
