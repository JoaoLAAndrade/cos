// What a sub or vendor sends through the portal. The browser sends the file and
// the fields; where the file goes and whose record it is come from the token,
// resolved here, never from an id the visitor typed. The original file name is
// never read: it could carry a TIN.
import "server-only";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { COMPLIANCE_FILES, JOB_FILES } from "@/lib/files/upload";
import { todayIn } from "@/lib/proposals/rules";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { parsePortalBillForm } from "@/lib/validation/bill";
import { parseComplianceForm } from "@/lib/validation/compliance";
import { PORTAL_MAX_BYTES, PORTAL_ORDER_STATUSES, sniffFile } from "./rules";
import { portalOrder, type PortalSession, resolvePortal } from "./server";

const failed = (error: string) => ({ ok: false as const, error });

type Upload = { bytes: Uint8Array; mime: string; extension: string };

/** The file of the form, judged by its size and by its first bytes. */
async function readUpload(form: FormData): Promise<Upload | { error: string }> {
  const file = form.get("file");
  if (!(file instanceof Blob) || file.size === 0) return { error: "fileRequired" };
  if (file.size > PORTAL_MAX_BYTES) return { error: "fileTooLarge" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffFile(bytes);
  return type ? { bytes, ...type } : { error: "fileType" };
}

/** Counts against the daily allowance of the link and stores under `folder`. */
async function store(session: PortalSession, bucket: string, folder: string, upload: Upload): Promise<{ path: string } | { error: string }> {
  const admin = createAdminSupabase();
  const allowed = await admin.rpc("portal_upload_allowed", { p_link: session.linkId, p_bytes: upload.bytes.length });
  if (allowed.error) return { error: "generic" };
  if (!allowed.data) return { error: "uploadLimit" };
  const path = `${folder}/${randomUUID()}.${upload.extension}`;
  const stored = await admin.storage.from(bucket).upload(path, upload.bytes, { contentType: upload.mime });
  return stored.error ? { error: "generic" } : { path };
}

async function discard(bucket: string, path: string) {
  const removed = await createAdminSupabase().storage.from(bucket).remove([path]);
  if (removed.error) console.error(`stored file left behind: ${removed.error.message}`);
}

/** The job a bill may be filed on: that of an own order the portal shows. */
async function billTarget(session: PortalSession, against: { kind: "po" | "job"; id: string }) {
  if (against.kind === "po") {
    const order = await portalOrder(session, against.id);
    return order && { jobId: order.job_id, orderId: order.id };
  }
  const { data, error } = await createAdminSupabase()
    .from("purchase_orders")
    .select("job_id")
    .eq("organization_id", session.orgId)
    .eq("contact_id", session.contactId)
    .eq("job_id", against.id)
    .in("status", [...PORTAL_ORDER_STATUSES])
    .limit(1);
  if (error) throw new Error(`orders unavailable: ${error.message}`);
  return data.length ? { jobId: data[0].job_id, orderId: null } : null;
}

export async function submitBill(token: string, form: FormData): Promise<ActionResult> {
  const session = await resolvePortal(token);
  if (!session) return failed("invalidLink");
  const parsed = parsePortalBillForm(form);
  if (!parsed.ok) return failed(parsed.error);
  const { against, vendorRef, billDate, amountCents } = parsed.input;
  const target = await billTarget(session, against);
  if (!target) return failed("invalidLink");
  const upload = await readUpload(form);
  if ("error" in upload) return failed(upload.error);

  const admin = createAdminSupabase();
  const contact = await admin.from("contacts").select("type").eq("organization_id", session.orgId).eq("id", session.contactId).maybeSingle();
  if (contact.error || !contact.data) return failed("generic");
  const saved = await store(session, JOB_FILES, `${session.orgId}/${target.jobId}`, upload);
  if ("error" in saved) return failed(saved.error);
  const record = await admin
    .from("files")
    .insert({ organization_id: session.orgId, job_id: target.jobId, storage_path: saved.path, mime_type: upload.mime, size_bytes: upload.bytes.length })
    .select("id")
    .single();
  if (record.error) {
    await discard(JOB_FILES, saved.path);
    return failed("generic");
  }
  const { error } = await admin.from("bills").insert({
    organization_id: session.orgId,
    job_id: target.jobId,
    contact_id: session.contactId,
    purchase_order_id: target.orderId,
    cost_type: contact.data.type === "vendor" ? "material" : "subcontractor",
    vendor_ref: vendorRef,
    bill_date: billDate,
    amount_cents: amountCents,
    file_id: record.data.id,
    source: "portal",
    status: "submitted",
  });
  if (error) {
    const removed = await admin.from("files").delete().eq("organization_id", session.orgId).eq("id", record.data.id);
    if (!removed.error) await discard(JOB_FILES, saved.path);
    return failed("generic");
  }
  revalidatePath("/bills", "layout");
  revalidatePath("/v/[token]", "page");
  return { ok: true };
}

/** A W-9 or a COI. It waits for review: the database sets that for anything from the portal. */
export async function submitCompliance(token: string, form: FormData): Promise<ActionResult> {
  const session = await resolvePortal(token);
  if (!session) return failed("invalidLink");
  // The day it arrived is ours to say.
  form.set("receivedOn", todayIn("America/New_York", new Date()));
  const parsed = parseComplianceForm(form);
  if (!parsed.ok) return failed(parsed.error);
  const upload = await readUpload(form);
  if ("error" in upload) return failed(upload.error);
  const saved = await store(session, COMPLIANCE_FILES, `${session.orgId}/${session.contactId}`, upload);
  if ("error" in saved) return failed(saved.error);

  const common = {
    organization_id: session.orgId,
    contact_id: session.contactId,
    kind: parsed.kind,
    storage_path: saved.path,
    received_on: parsed.data.receivedOn,
    source: "portal" as const,
    status: "pending_review" as const,
  };
  const { error } = await createAdminSupabase()
    .from("contact_compliance_documents")
    .insert(
      parsed.kind === "w9"
        ? {
            ...common,
            legal_name: parsed.data.legalName,
            business_name: parsed.data.businessName,
            tax_classification: parsed.data.taxClassification,
            tin_type: parsed.data.tinType,
            tin_last4: parsed.data.tinLast4,
            signed_on: parsed.data.signedOn,
          }
        : {
            ...common,
            coverage: parsed.data.coverage,
            insurer: parsed.data.insurer,
            policy_number: parsed.data.policyNumber,
            expires_on: parsed.data.expiresOn,
            limit_cents: parsed.data.limitCents,
          },
    );
  if (error) {
    await discard(COMPLIANCE_FILES, saved.path);
    return failed("generic");
  }
  revalidatePath("/contacts", "layout");
  return { ok: true };
}
