"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import type { Capability } from "@/lib/auth/permissions";
import { validatePayment } from "@/lib/invoicing/calc";
import { draftInvoiceSchema, type DraftInvoiceInput, parsePaymentForm, type PaymentInput, paymentSchema } from "@/lib/invoicing/rules";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { createServerSupabase } from "@/lib/supabase/server";
import { generateToken, hashToken } from "@/lib/tokens";
import { isUuid } from "@/lib/validation/crm";

type Tables = Database["public"]["Tables"];

const failed = (error: string) => ({ ok: false as const, error });
const done = () => {
  revalidatePath("/jobs", "layout");
  return { ok: true as const };
};

const FINAL_ERRORS = ["finalExists", "noDeposit", "nothingLeft"];

/** The database computes every amount from the budget and the signed documents. */
export async function createFinalInvoice(jobId: string): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "invoices.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(jobId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const created = await supabase.rpc("create_final_invoice", { p_org: orgId, p_job: jobId });
  if (created.error) return failed(FINAL_ERRORS.find((key) => key === created.error.message) ?? "generic");
  revalidatePath("/jobs", "layout");
  redirect(`/jobs/${jobId}/invoices/${created.data}`);
}

/** The invoice of the active company, read as the user. */
async function load(invoiceId: string, capability: Capability) {
  const membership = await getMembership();
  if (assertCapability(membership, capability)) return failed("forbidden");
  const { orgId } = membership;
  if (!isUuid(invoiceId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("invoices").select("*").eq("organization_id", orgId).eq("id", invoiceId).maybeSingle();
  if (error) return failed("generic");
  if (!data) return failed("notFound");
  return { ok: true as const, supabase, orgId, invoice: data };
}

/** Only the dates: the amounts come from the signed documents. */
export async function updateDraftInvoice(invoiceId: string, input: DraftInvoiceInput): Promise<ActionResult> {
  const parsed = draftInvoiceSchema.safeParse(input);
  if (!parsed.success) return failed("invalidDate");
  const context = await load(invoiceId, "invoices.write");
  if (!context.ok) return context;
  if (context.invoice.status !== "draft") return failed("invoiceLocked");
  const { error } = await context.supabase
    .from("invoices")
    .update({ issue_date: parsed.data.issueDate, due_date: parsed.data.dueDate })
    .eq("organization_id", context.orgId)
    .eq("id", invoiceId);
  return error ? failed("generic") : done();
}

export async function saveDraftInvoice(invoiceId: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  return updateDraftInvoice(invoiceId, { issueDate: String(form.get("issueDate") ?? ""), dueDate: String(form.get("dueDate") ?? "") });
}

/**
 * Marks the invoice as sent and makes its public link, replacing any older one.
 * The address is returned only here: the database keeps just the hash of the token.
 */
export async function sendInvoice(invoiceId: string): Promise<ActionResult & { url?: string }> {
  const context = await load(invoiceId, "invoices.write");
  if (!context.ok) return context;
  if (context.invoice.status === "void") return failed("voided");

  const token = generateToken();
  // The database stamps the first sending and turns "sent" into paid or partially paid when there
  // is money already, so the link survives even if a payment typed on the draft is deleted later.
  const changes: Tables["invoices"]["Update"] = { status: "sent", public_token_hash: hashToken(token), token_expires_at: null };
  const saved = await createAdminSupabase()
    .from("invoices")
    .update(changes)
    .eq("organization_id", context.orgId)
    .eq("id", invoiceId)
    .eq("status", context.invoice.status)
    .select("id");
  revalidatePath("/jobs", "layout");
  if (saved.error || saved.data.length === 0) return failed("generic");
  return { ok: true, url: `${(await headers()).get("origin") ?? ""}/i/${token}` };
}

/** The public link stops working at once. A new one can be made by sending again. */
export async function revokeInvoiceLink(invoiceId: string): Promise<ActionResult> {
  const context = await load(invoiceId, "invoices.write");
  if (!context.ok) return context;
  const saved = await createAdminSupabase()
    .from("invoices")
    .update({ public_token_hash: null })
    .eq("organization_id", context.orgId)
    .eq("id", invoiceId)
    .select("id");
  if (saved.error || saved.data.length === 0) return failed("generic");
  return done();
}

export async function voidInvoice(invoiceId: string): Promise<ActionResult> {
  const context = await load(invoiceId, "invoices.void");
  if (!context.ok) return context;
  // Nothing could bill the contract again without its deposit.
  if (context.invoice.kind === "deposit") return failed("depositVoid");
  if (context.invoice.paid_cents > 0) return failed("hasPayments");
  const saved = await createAdminSupabase()
    .from("invoices")
    .update({ status: "void" })
    .eq("organization_id", context.orgId)
    .eq("id", invoiceId)
    .neq("status", "void")
    // Checked again in the write: a payment may have just arrived.
    .eq("paid_cents", 0)
    .select("id");
  if (saved.error || saved.data.length === 0) return failed("generic");
  return done();
}

export async function recordPayment(invoiceId: string, input: PaymentInput): Promise<ActionResult> {
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) return failed("invalidInput");
  const context = await load(invoiceId, "payments.write");
  if (!context.ok) return context;
  const { invoice, orgId, supabase } = context;
  if (invoice.status === "void") return failed("voided");
  const v = parsed.data;
  const check = validatePayment(invoice.total_cents - invoice.paid_cents, v.amountCents);
  if (!check.ok) return failed(check.reason === "non_positive" ? "nonPositive" : "exceedsBalance");
  const { error } = await supabase.from("payments").insert({
    organization_id: orgId,
    invoice_id: invoiceId,
    amount_cents: v.amountCents,
    method: v.method,
    paid_on: v.paidOn,
    reference: v.reference,
  });
  // The database checks the balance again, for two payments typed at once.
  if (error) return failed(/exceeds the invoice balance/.test(error.message) ? "exceedsBalance" : "generic");
  return done();
}

export async function savePayment(invoiceId: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  const parsed = parsePaymentForm(form);
  if (!parsed.ok) return failed(parsed.error);
  return recordPayment(invoiceId, { ...parsed.input, reference: parsed.input.reference ?? "" });
}

export async function deletePayment(paymentId: string): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "payments.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(paymentId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("payments").delete().eq("organization_id", orgId).eq("id", paymentId).select("id");
  // A lien waiver points at its payment: a draft is removed first; a signed one keeps the payment.
  if (error) return failed(error.code === "23503" ? "paymentHasWaiver" : "generic");
  return data.length ? done() : failed("notFound");
}
