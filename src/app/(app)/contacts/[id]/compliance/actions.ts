"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership, type Membership } from "@/lib/auth/active-org";
import { COMPLIANCE_FILES } from "@/lib/files/upload";
import { createServerSupabase } from "@/lib/supabase/server";
import { parseComplianceForm, reviewSchema } from "@/lib/validation/compliance";
import { isUuid } from "@/lib/validation/crm";

const failed = (error: string) => ({ ok: false as const, error });
const capabilityFor = (kind: "w9" | "coi") => (kind === "w9" ? ("w9.manage" as const) : ("coi.manage" as const));

/** The file is already in storage (`storagePath`); it is thrown away when the document is refused. */
export async function addComplianceDocument(contactId: string, form: FormData): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, capabilityFor(form.get("kind") === "w9" ? "w9" : "coi"));
  if (denied) return denied;
  const { orgId } = membership;
  const path = String(form.get("storagePath") ?? "");
  const [org, contact, name, ...rest] = path.split("/");
  if (!isUuid(contactId) || org !== orgId || contact !== contactId || rest.length || !/^[0-9a-f-]{36}\.(pdf|jpg|png)$/.test(name ?? "")) {
    return failed("invalidInput");
  }
  const supabase = await createServerSupabase();
  const bucket = supabase.storage.from(COMPLIANCE_FILES);
  // The database refuses to remove a file some document already points at.
  const discard = async (error: string) => {
    const removed = await bucket.remove([path]);
    if (removed.error) console.error(`stored file left behind: ${removed.error.message}`);
    return failed(error);
  };
  const parsed = parseComplianceForm(form);
  if (!parsed.ok) return discard(parsed.error);
  const found = await bucket.createSignedUrl(path, 1);
  if (found.error) return failed("uploadFailed");

  const common = {
    organization_id: orgId,
    contact_id: contactId,
    kind: parsed.kind,
    storage_path: path,
    received_on: parsed.data.receivedOn,
    // Filed by whoever reviews: only what comes from the portal waits (spec §7.5).
    status: "accepted" as const,
  };
  const { error } = await supabase.from("contact_compliance_documents").insert(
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
  if (error) return discard("generic");
  revalidatePath("/contacts", "layout");
  return { ok: true };
}

/** The document of the active company, when the role manages its kind. */
async function managed(membership: Membership, id: string) {
  if (!isUuid(id)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("contact_compliance_documents")
    .select("kind")
    .eq("organization_id", membership.orgId)
    .eq("id", id)
    .maybeSingle();
  if (error) return failed("generic");
  if (!data) return failed("notFound");
  return assertCapability(membership, capabilityFor(data.kind)) ?? { ok: true as const, supabase };
}

export async function reviewComplianceDocument(id: string, decision: "accepted" | "rejected", reason?: string): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "coi.manage");
  if (denied) return denied;
  const parsed = reviewSchema.safeParse({ decision, reason: reason ?? null });
  if (!parsed.success) return failed(parsed.error.issues[0].message === "fullTin" ? "fullTin" : "invalidInput");
  const doc = await managed(membership, id);
  if (!("supabase" in doc)) return doc;
  const { data, error } = await doc.supabase
    .from("contact_compliance_documents")
    .update({ status: parsed.data.decision, rejection_reason: parsed.data.decision === "rejected" ? parsed.data.reason : null })
    .eq("organization_id", membership.orgId)
    .eq("id", id)
    .select("id");
  if (error) return failed("generic");
  if (!data.length) return failed("notFound");
  revalidatePath("/contacts", "layout");
  return { ok: true };
}

/** An address for the file that works for one minute. */
export async function complianceFileUrl(id: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "coi.manage");
  if (denied && !denied.ok) return failed(denied.error);
  const doc = await managed(membership, id);
  if (!("supabase" in doc)) return doc.ok ? failed("generic") : doc;
  const path = await doc.supabase.rpc("compliance_file_path", { p_id: id });
  if (path.error) return failed("fileUnavailable");
  const signed = await doc.supabase.storage.from(COMPLIANCE_FILES).createSignedUrl(path.data, 60);
  if (signed.error) return failed("fileUnavailable");
  return { ok: true, url: signed.data.signedUrl };
}
