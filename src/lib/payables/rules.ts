// Bills to pay (spec §7.4). These give the friendly message; the guarantee is the
// database (triggers on public.bill_payments).
import type { Cents } from "../money";
import { type ComplianceDoc, payBlockReason } from "../compliance/status";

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

export const BILL_FILTERS = ["open", "waiting", "topay", "due7", "overdue", "paid", "all"] as const;
export type BillFilter = (typeof BILL_FILTERS)[number];

const UNPAID: BillStatus[] = ["submitted", "approved", "partially_paid"];

/** The statuses a filter of the payables list can show; null for every one. */
export const FILTER_STATUSES: Record<BillFilter, BillStatus[] | null> = {
  open: UNPAID,
  waiting: ["submitted"],
  topay: ["approved", "partially_paid"],
  due7: UNPAID,
  overdue: UNPAID,
  paid: ["paid"],
  all: null,
};

/** `today` and `dueOn` are calendar days in New York. */
export function billMatches(bill: { status: BillStatus; dueOn: string | null }, filter: BillFilter, today: string): boolean {
  const statuses = FILTER_STATUSES[filter];
  if (statuses && !statuses.includes(bill.status)) return false;
  if (filter === "overdue") return bill.dueOn !== null && bill.dueOn < today;
  if (filter !== "due7") return true;
  const limit = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  return bill.dueOn !== null && bill.dueOn >= today && bill.dueOn <= limit;
}

export type PayBlock = { reason: "no_w9" } | { reason: "coi_missing" } | { reason: "coi_expired"; expiresOn: string };

/** payBlockReason with the date to show. `docs` must include the W-9s, so only w9.manage may ask. */
export function payBlockDetail(contact: { id: string; type: string }, docs: ComplianceDoc[], paidOn: string): PayBlock | null {
  const reason = payBlockReason(contact, docs, paidOn);
  if (reason !== "coi_expired") return reason ? { reason } : null;
  const expiresOn = docs
    .filter((d) => d.contact_id === contact.id && d.kind === "coi" && d.status === "accepted" && d.coverage === "general_liability")
    .map((d) => d.expires_on ?? "")
    .sort()
    .at(-1);
  return expiresOn ? { reason, expiresOn } : { reason: "coi_missing" };
}
