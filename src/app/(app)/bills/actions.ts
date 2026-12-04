"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { listComplianceDocs } from "@/app/(app)/contacts/[id]/compliance/data";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { canManageCompany } from "@/lib/auth/members";
import { discardReceipt } from "@/lib/files/server";
import { requestIncomingWaiver } from "@/lib/lien-waivers/server";
import { parseLocale } from "@/lib/locale";
import { payBlockMessage } from "@/lib/payables/message";
import { type BillStatus, payBlockDetail, validateBillPayment } from "@/lib/payables/rules";
import { todayIn } from "@/lib/proposals/rules";
import type { Database } from "@/lib/supabase/database.types";
import { createServerSupabase } from "@/lib/supabase/server";
import { parseBillForm, parseBillPaymentForm, rejectionSchema } from "@/lib/validation/bill";
import { isUuid } from "@/lib/validation/crm";

const failed = (error: string, params?: Record<string, string>) => ({ ok: false as const, error, params });
const done = () => {
  revalidatePath("/bills", "layout");
  revalidatePath("/jobs", "layout");
  return { ok: true as const };
};

/** The file, if any, was already uploaded by the browser; it is thrown away when the bill is refused. */
export async function createBill(jobId: string, form: FormData): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "bills.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(jobId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const upload = String(form.get("fileId") ?? "");
  const refuse = async (error: string) => {
    if (isUuid(upload)) await discardReceipt(supabase, orgId, jobId, upload);
    return failed(error);
  };
  const parsed = parseBillForm(form);
  if (!parsed.ok) return refuse(parsed.error);
  const v = parsed.input;
  // Status, source and approval are the database's: users cannot send them.
  const { error } = await supabase.from("bills").insert({
    organization_id: orgId,
    job_id: jobId,
    contact_id: v.contactId,
    purchase_order_id: v.purchaseOrderId,
    cost_type: v.costType,
    cost_code_id: v.costCodeId,
    vendor_ref: v.vendorRef,
    bill_date: v.billDate,
    due_on: v.dueOn,
    amount_cents: v.amountCents,
    file_id: v.fileId,
  });
  if (!error) return done();
  if (error.code === "55000") return refuse("orderNotBillable");
  if (error.code === "23503") return refuse("orderMismatch");
  if (error.code === "23514") return refuse("vendorRequired");
  return refuse("generic");
}

/** Moves a bill of the active company out of one of the `from` statuses; the database guards the rest. */
async function move(id: string, from: BillStatus[], change: Database["public"]["Tables"]["bills"]["Update"]): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "bills.approve");
  if (denied) return denied;
  if (!isUuid(id)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("bills").update(change)
    .eq("organization_id", membership.orgId).eq("id", id).in("status", from).select("id");
  if (error) return failed("generic");
  return data.length ? done() : failed("billChanged");
}

export async function approveBill(id: string): Promise<ActionResult> {
  return move(id, ["submitted"], { status: "approved" });
}

export async function rejectBill(id: string, reason: string): Promise<ActionResult> {
  const parsed = rejectionSchema.safeParse(reason);
  return parsed.success ? move(id, ["submitted"], { status: "rejected", rejection_reason: parsed.data }) : failed("reasonRequired");
}

/** Only a bill with no money on it. */
export async function voidBill(id: string): Promise<ActionResult> {
  return move(id, ["submitted", "approved", "rejected"], { status: "void" });
}

const DATABASE_ERRORS: Record<string, string> = {
  sub_not_payable: "notPayable",
  bill_not_approved: "notApproved",
  bill_over_balance: "overBalance",
  payment_in_future: "futureDate",
};

export async function recordBillPayment(id: string, form: FormData): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "bills.pay");
  if (denied) return denied;
  const { orgId, role } = membership;
  if (!isUuid(id)) return failed("invalidInput");
  const parsed = parseBillPaymentForm(form);
  if (!parsed.ok) return failed(parsed.error);
  const payment = parsed.input;
  const supabase = await createServerSupabase();
  const found = await supabase.from("bills").select("status, amount_cents, paid_cents, contacts(id, type)")
    .eq("organization_id", orgId).eq("id", id).maybeSingle();
  if (found.error) return failed("generic");
  if (!found.data?.contacts) return failed("notFound");
  const bill = found.data;
  const contact = found.data.contacts;
  // The friendly message; the database refuses the payment on its own (trigger).
  // The papers must be good today, whatever past date was typed.
  const today = todayIn("America/New_York", new Date());
  const block = payBlockDetail(contact, await listComplianceDocs(orgId, role, contact.id), today);
  const verdict = validateBillPayment(
    { status: bill.status, amountCents: bill.amount_cents, paidCents: bill.paid_cents },
    payment.amountCents,
    block && (block.reason === "no_w9" ? "no_w9" : "coi_expired"),
  );
  if (verdict === "not_approved") return failed("notApproved");
  if (verdict === "over_balance") return failed("overBalance");
  if (block) {
    const message = payBlockMessage(block, today, parseLocale(await getLocale()));
    return failed(message.error, message.values);
  }
  const { data, error } = await supabase.from("bill_payments").insert({
    organization_id: orgId,
    bill_id: id,
    amount_cents: payment.amountCents,
    method: payment.method,
    paid_on: payment.paidOn,
    reference: payment.reference,
  }).select("id").single();
  if (error) return failed(DATABASE_ERRORS[error.message] ?? "generic");
  try {
    await requestIncomingWaiver(supabase, orgId, data.id);
  } catch (cause) {
    // The money is recorded either way; the bill page offers to ask again.
    console.error("lien waiver request", cause);
  }
  return done();
}

/** For a payment recorded by mistake: the bill gets its balance back. */
export async function deleteBillPayment(billPaymentId: string): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "bills.pay");
  if (denied) return denied;
  const { orgId, role } = membership;
  if (!canManageCompany(role)) return failed("forbidden");
  if (!isUuid(billPaymentId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const found = await supabase.from("bill_payments").select("id").eq("organization_id", orgId).eq("id", billPaymentId).maybeSingle();
  if (found.error) return failed("generic");
  if (!found.data) return failed("notFound");
  // The database checks the role again, voids an unsigned waiver and refuses a signed one.
  const { error } = await supabase.rpc("delete_bill_payment", { p_id: billPaymentId });
  if (error) return failed(error.message === "waiver_signed" ? "waiverSigned" : "generic");
  return done();
}

/** For a payment with no waiver: one made before waivers existed, or whose request failed. */
export async function requestPaymentWaiver(billPaymentId: string): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "waivers.incoming.manage");
  if (denied) return denied;
  if (!isUuid(billPaymentId)) return failed("invalidInput");
  try {
    const result = await requestIncomingWaiver(await createServerSupabase(), membership.orgId, billPaymentId);
    if (result === "notFound" || result === "notSub") return failed("notFound");
  } catch (cause) {
    console.error("lien waiver request", cause);
    return failed("generic");
  }
  return done();
}
