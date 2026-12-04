"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { can, type Capability } from "@/lib/auth/permissions";
import { canonicalHash } from "@/lib/documents/snapshot";
import { discardReceipt } from "@/lib/files/server";
import { fillGaWaiver, type WaiverForm } from "@/lib/lien-waivers/fill";
import { GA_FORM_TEXT_VERSION } from "@/lib/lien-waivers/ga-forms";
import { isPaidInFull, missingFields, outgoingDefaults, waiverFieldsOf } from "@/lib/lien-waivers/outgoing";
import { signedWaiverPdf } from "@/lib/lien-waivers/server";
import { parseAccept, todayIn } from "@/lib/proposals/rules";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";
import { parseWaiverDraftForm, type WaiverDraftInput, waiverDraftSchema } from "@/lib/validation/waiver";

const failed = (error: string) => ({ ok: false as const, error });
const done = () => {
  revalidatePath("/jobs", "layout");
  return { ok: true as const };
};

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>;

/** Contract plus accepted change orders against every payment received on the job. */
async function paidInFull(supabase: Supabase, orgId: string, jobId: string): Promise<boolean> {
  const [contract, invoices] = await Promise.all([
    supabase.from("job_contract_totals").select("revised_cents").eq("organization_id", orgId).eq("job_id", jobId).maybeSingle(),
    supabase.from("invoices").select("paid_cents").eq("organization_id", orgId).eq("job_id", jobId).neq("status", "void"),
  ]);
  if (contract.error) throw new Error(`contract unavailable: ${contract.error.message}`);
  if (invoices.error) throw new Error(`invoices unavailable: ${invoices.error.message}`);
  return isPaidInFull(contract.data?.revised_cents ?? null, invoices.data.reduce((sum, invoice) => sum + invoice.paid_cents, 0));
}

/** A new draft for a client payment, filled from the job; an existing one of the same form is opened instead. */
export async function draftOutgoingWaiver(paymentId: string, form: WaiverForm): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "waivers.outgoing.prepare");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(paymentId) || (form !== "interim" && form !== "final")) return failed("invalidInput");
  const supabase = await createServerSupabase();

  const payment = await supabase.from("payments").select("id, amount_cents, paid_on, invoices(job_id)")
    .eq("organization_id", orgId).eq("id", paymentId).maybeSingle();
  if (payment.error) return failed("generic");
  const jobId = payment.data?.invoices?.job_id;
  if (!payment.data || !jobId) return failed("notFound");

  const existing = await supabase.from("lien_waivers").select("id").eq("organization_id", orgId)
    .eq("payment_id", paymentId).eq("form", form).neq("status", "void").limit(1);
  if (existing.error) return failed("generic");
  let id = existing.data[0]?.id;

  if (!id) {
    if (form === "final" && !(await paidInFull(supabase, orgId, jobId))) return failed("notFullyPaid");
    const [job, org] = await Promise.all([
      supabase.from("jobs").select("*, contacts(name)").eq("organization_id", orgId).eq("id", jobId).single(),
      supabase.from("organizations").select("name, address").eq("id", orgId).single(),
    ]);
    if (job.error || org.error) return failed("generic");
    const created = await supabase.from("lien_waivers").insert({
      organization_id: orgId,
      job_id: jobId,
      direction: "outgoing",
      form,
      amount_cents: payment.data.amount_cents,
      through_date: form === "interim" ? payment.data.paid_on : null,
      payment_id: paymentId,
      ...outgoingDefaults(job.data, job.data.contacts?.name ?? "", org.data),
    }).select("id").single();
    if (created.error) return failed("generic");
    id = created.data.id;
  }
  revalidatePath("/jobs", "layout");
  redirect(`/jobs/${jobId}/waivers#waiver-${id}`);
}

export async function newOutgoingWaiver(paymentId: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  return draftOutgoingWaiver(paymentId, String(form.get("form")) as WaiverForm);
}

/** The outgoing draft of the active company, read as the user. */
async function draft(id: string, capability: Capability) {
  const membership = await getMembership();
  if (assertCapability(membership, capability)) return failed("forbidden");
  const { orgId } = membership;
  if (!isUuid(id)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("lien_waivers").select("*")
    .eq("organization_id", orgId).eq("id", id).eq("direction", "outgoing").maybeSingle();
  if (error) return failed("generic");
  if (!data) return failed("notFound");
  if (data.status !== "draft") return failed("locked");
  return { ok: true as const, supabase, orgId, waiver: data };
}

/** What the office may still write on: an outgoing draft, or a request the sub has not signed. */
async function editable(id: string) {
  const { orgId, role } = await getMembership();
  if (!can(role, "waivers.outgoing.prepare") && !can(role, "waivers.incoming.manage")) return failed("forbidden");
  if (!isUuid(id)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("lien_waivers").select("*").eq("organization_id", orgId).eq("id", id).maybeSingle();
  if (error) return failed("generic");
  if (!data) return failed("notFound");
  const incoming = data.direction === "incoming";
  if (!can(role, incoming ? "waivers.incoming.manage" : "waivers.outgoing.prepare")) return failed("forbidden");
  if (data.status !== (incoming ? "requested" : "draft")) return failed("locked");
  return { ok: true as const, supabase, orgId, waiver: data };
}

export async function updateWaiverDraft(id: string, fields: WaiverDraftInput): Promise<ActionResult> {
  const parsed = waiverDraftSchema.safeParse(fields);
  if (!parsed.success) return failed("invalidInput");
  const context = await editable(id);
  if (!context.ok) return context;
  const { through_date, ...texts } = parsed.data;
  const interim = context.waiver.form === "interim";
  if (interim && !through_date) return failed("invalidDate");
  const { data, error } = await context.supabase.from("lien_waivers")
    .update({ ...texts, through_date: interim ? through_date : null })
    .eq("organization_id", context.orgId).eq("id", id).eq("status", context.waiver.status).select("id");
  if (error) return failed("generic");
  return data.length ? done() : failed("locked");
}

export async function saveWaiverDraft(id: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  const parsed = parseWaiverDraftForm(form);
  return parsed.ok ? updateWaiverDraft(id, parsed.input) : failed(parsed.error);
}

export async function deleteWaiverDraft(id: string): Promise<ActionResult> {
  const context = await draft(id, "waivers.outgoing.prepare");
  if (!context.ok) return context;
  const { data, error } = await context.supabase.from("lien_waivers").delete()
    .eq("organization_id", context.orgId).eq("id", id).eq("status", "draft").select("id");
  if (error) return failed("generic");
  return data.length ? done() : failed("locked");
}

/**
 * Signs for the company. `seen` is the version of the draft on the signer's screen:
 * a draft changed since then is shown again instead of signed.
 */
export async function signOutgoingWaiver(
  id: string,
  input: { signerName: string; signaturePng: string },
  seen?: string,
): Promise<ActionResult> {
  const context = await draft(id, "waivers.outgoing.sign");
  if (!context.ok) return context;
  const { supabase, orgId, waiver } = context;
  const parsed = parseAccept({ signerName: input.signerName, signaturePng: input.signaturePng, consent: true });
  if (!parsed.ok) return failed(parsed.error);
  if (seen && seen !== waiver.updated_at) return failed("changed");
  if (missingFields(waiver).length) return failed("missingFields");
  // A payment may have been deleted since the draft was made.
  if (waiver.form === "final" && !(await paidInFull(supabase, orgId, waiver.job_id))) return failed("notFullyPaid");

  const org = await supabase.from("organizations").select("timezone").eq("id", orgId).single();
  if (org.error) return failed("generic");
  const filled = fillGaWaiver(waiver.form, waiverFieldsOf(waiver, todayIn(org.data.timezone, new Date()), parsed.signerName));

  const bucket = createAdminSupabase().storage.from("signatures");
  // A new name per attempt: of two clicks, only the file of the one that counts stays.
  const path = `${orgId}/${waiver.job_id}/waiver-${id}-${randomUUID()}.png`;
  if ((await bucket.upload(path, parsed.image, { contentType: "image/png" })).error) return failed("generic");
  const signed = await supabase.rpc("sign_outgoing_waiver", {
    p_id: id,
    p_signer_name: parsed.signerName,
    p_signature_path: path,
    p_hash: canonicalHash({ version: GA_FORM_TEXT_VERSION, ...filled }),
  });
  // The file stays on an error: the answer may have been lost after the signature was saved.
  if (signed.error) return failed("generic");

  try {
    const row = await supabase.from("lien_waivers").select("*").eq("organization_id", orgId).eq("id", id).single();
    if (row.error) throw new Error(row.error.message);
    await signedWaiverPdf(row.data);
  } catch (cause) {
    // The signature is already saved; the PDF is made again on the first download.
    console.error("signed PDF", cause);
  }
  return done();
}

/** The waiver the sub signed on paper. The scan was already uploaded by the browser; it is thrown away when refused. */
export async function attachPaperWaiver(waiverId: string, form: FormData): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "waivers.incoming.manage");
  if (denied) return denied;
  const { orgId } = membership;
  const fileId = String(form.get("fileId") ?? "");
  if (!isUuid(waiverId) || !isUuid(fileId)) return failed("fileRequired");
  const supabase = await createServerSupabase();
  const found = await supabase.from("lien_waivers").select("job_id, status")
    .eq("organization_id", orgId).eq("id", waiverId).eq("direction", "incoming").maybeSingle();
  if (found.error) return failed("generic");
  if (!found.data) return failed("notFound");
  const jobId = found.data.job_id;
  const refuse = async (error: string) => {
    await discardReceipt(supabase, orgId, jobId, fileId);
    return failed(error);
  };
  if (found.data.status !== "requested") return refuse("locked");
  // A photo of the daily log is seen by the field: it cannot be the scan.
  const file = await supabase.from("files").select("id")
    .eq("organization_id", orgId).eq("job_id", jobId).eq("id", fileId).is("daily_log_id", null).maybeSingle();
  if (file.error) return failed("generic");
  if (!file.data) return failed("fileRequired");
  const { data, error } = await supabase.from("lien_waivers").update({ status: "signed", upload_file_id: fileId })
    .eq("organization_id", orgId).eq("id", waiverId).eq("status", "requested").select("id");
  if (error) return refuse(error.message === "waiver_scan" ? "scanNotAllowed" : "generic");
  if (!data.length) return refuse("locked");
  revalidatePath("/bills", "layout");
  return done();
}
