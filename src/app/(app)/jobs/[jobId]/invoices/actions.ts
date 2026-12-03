"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { getActiveOrgId, getMembership } from "@/lib/auth/active-org";
import { canManageCompany } from "@/lib/auth/members";
import { validatePayment } from "@/lib/invoicing/calc";
import { draftInvoiceSchema, type DraftInvoiceInput, finalInvoiceAmounts, parsePaymentForm, type PaymentInput, paymentSchema } from "@/lib/invoicing/rules";
import { parseLocale } from "@/lib/locale";
import { documentTexts } from "@/lib/pdf/layout";
import { snapshotOf } from "@/lib/proposals/server";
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

export async function createFinalInvoice(jobId: string): Promise<ActionResult> {
  const orgId = await getActiveOrgId();
  if (!isUuid(jobId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const [budget, invoices, proposal] = await Promise.all([
    supabase.from("budgets").select("contract_total_cents").eq("organization_id", orgId).eq("job_id", jobId).maybeSingle(),
    supabase.from("invoices").select("kind, language, total_cents, tax_cents")
      .eq("organization_id", orgId).eq("job_id", jobId).neq("status", "void"),
    supabase.from("proposals").select("number, snapshot").eq("organization_id", orgId).eq("job_id", jobId).eq("status", "accepted").maybeSingle(),
  ]);
  if (budget.error || invoices.error || proposal.error) return failed("generic");
  if (invoices.data.some((i) => i.kind === "final")) return failed("finalExists");
  const deposit = invoices.data.find((i) => i.kind === "deposit");
  if (!budget.data || !deposit || !proposal.data) return failed("noDeposit");

  // The contract tax is the one the client signed, not today's setting.
  const amounts = finalInvoiceAmounts(budget.data.contract_total_cents, snapshotOf(proposal.data).totals.taxCents, {
    totalCents: deposit.total_cents,
    taxCents: deposit.tax_cents,
  });
  if (amounts.totalCents === 0) return failed("nothingLeft");

  const language = parseLocale(deposit.language);
  // The number comes from the company counter (database trigger); users cannot send it.
  const row = {
    organization_id: orgId,
    job_id: jobId,
    kind: "final",
    language,
    subtotal_cents: amounts.subtotalCents,
    tax_cents: amounts.taxCents,
    total_cents: amounts.totalCents,
  } as Tables["invoices"]["Insert"];
  const created = await supabase.from("invoices").insert(row).select("id").single();
  // Unique index: another click got there first.
  if (created.error) return failed(created.error.code === "23505" ? "finalExists" : "generic");
  const line = await supabase.from("invoice_lines").insert({
    organization_id: orgId,
    invoice_id: created.data.id,
    description: `${documentTexts[language].finalLine} - ${proposal.data.number}`,
    qty: 1,
    unit: "each",
    unit_price_cents: amounts.subtotalCents,
    amount_cents: amounts.subtotalCents,
  });
  if (line.error) {
    // Server key: only owners and admins may delete, and an empty invoice must not stay.
    await createAdminSupabase().from("invoices").delete().eq("organization_id", orgId).eq("id", created.data.id);
    return failed("generic");
  }
  revalidatePath("/jobs", "layout");
  redirect(`/jobs/${jobId}/invoices/${created.data.id}`);
}

/** The invoice of the active company, read as the user. */
async function load(invoiceId: string) {
  const orgId = await getActiveOrgId();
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
  const context = await load(invoiceId);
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
  const { role } = await getMembership();
  if (!canManageCompany(role)) return failed("forbidden");
  const context = await load(invoiceId);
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

export async function voidInvoice(invoiceId: string): Promise<ActionResult> {
  const { role } = await getMembership();
  if (!canManageCompany(role)) return failed("forbidden");
  const context = await load(invoiceId);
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
  const context = await load(invoiceId);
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
  const { orgId, role } = await getMembership();
  if (!canManageCompany(role)) return failed("forbidden");
  if (!isUuid(paymentId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("payments").delete().eq("organization_id", orgId).eq("id", paymentId).select("id");
  if (error) return failed("generic");
  return data.length ? done() : failed("notFound");
}
