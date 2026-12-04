// A sub reads and signs, through the portal, the waivers asked of them.
import "server-only";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { canonicalHash } from "@/lib/documents/snapshot";
import { fillGaWaiver } from "@/lib/lien-waivers/fill";
import { GA_FORM_TEXT_VERSION } from "@/lib/lien-waivers/ga-forms";
import { officeBlanks } from "@/lib/lien-waivers/incoming";
import { waiverFieldsOf } from "@/lib/lien-waivers/outgoing";
import { signedWaiverPdf, type Waiver } from "@/lib/lien-waivers/server";
import { parseAccept, todayIn } from "@/lib/proposals/rules";
import { statusOf, visitor } from "@/lib/signing/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/validation/crm";
import { type PortalSession, resolvePortal } from "./server";

const failed = (error: string): ActionResult => ({ ok: false, error });

/** A waiver asked of the contact of the link, waiting or already signed; otherwise null. */
export async function portalWaiver({ orgId, contactId }: PortalSession, waiverId: string): Promise<Waiver | null> {
  if (!isUuid(waiverId)) return null;
  const { data, error } = await createAdminSupabase()
    .from("lien_waivers")
    .select("*")
    .eq("organization_id", orgId)
    .eq("contact_id", contactId)
    .eq("direction", "incoming")
    .eq("id", waiverId)
    .in("status", ["requested", "signed"])
    .maybeSingle();
  if (error) throw new Error(`waiver unavailable: ${error.message}`);
  return data;
}

const extraSchema = z.object({ signerAddress: z.string().trim().min(1).max(300), seen: z.string().max(40) });

/** `seen` is the version of the waiver on the signer's screen: one changed since then is shown again. */
export async function signWaiver(token: string, waiverId: string, input: unknown): Promise<ActionResult> {
  const parsed = parseAccept(input);
  if (!parsed.ok) return failed(parsed.error);
  const extra = extraSchema.safeParse(input);
  if (!extra.success) return failed("addressRequired");
  const session = await resolvePortal(token);
  const waiver = session && (await portalWaiver(session, waiverId));
  if (!session || !waiver) return failed("invalidLink");
  if (waiver.status === "signed") return failed("alreadySigned");
  if (waiver.updated_at !== extra.data.seen) return failed("changed");
  if (officeBlanks(waiver).length) return failed("incomplete");

  const admin = createAdminSupabase();
  const org = await admin.from("organizations").select("timezone").eq("id", session.orgId).single();
  if (org.error) return failed("generic");
  const bucket = admin.storage.from("signatures");
  const path = `${session.orgId}/${waiver.job_id}/waiver-${waiver.id}-${randomUUID()}.png`;
  if ((await bucket.upload(path, parsed.image, { contentType: "image/png" })).error) return failed("generic");

  // The address is the signer's: it is written first, and only on the version they read.
  const ready = await admin
    .from("lien_waivers")
    .update({ signer_address: extra.data.signerAddress })
    .eq("organization_id", session.orgId)
    .eq("contact_id", session.contactId)
    .eq("id", waiver.id)
    .eq("status", "requested")
    .eq("updated_at", extra.data.seen)
    .select("*")
    .maybeSingle();
  if (ready.error || !ready.data) {
    await bucket.remove([path]);
    return failed(ready.error ? "generic" : "changed");
  }
  const filled = fillGaWaiver(waiver.form, waiverFieldsOf(ready.data, todayIn(org.data.timezone, new Date()), parsed.signerName));
  const { data, error } = await admin.rpc("sign_incoming_waiver", {
    p_id: waiver.id,
    p_contact: session.contactId,
    p_signer_name: parsed.signerName,
    p_signature_path: path,
    p_hash: canonicalHash({ version: GA_FORM_TEXT_VERSION, ...filled }),
    ...(await visitor()),
  });
  // The file stays on an error: the answer may have been lost after the signature was saved.
  if (error) return failed("generic");
  if (statusOf(data) !== "signed") {
    await bucket.remove([path]);
    return failed(statusOf(data) === "already_signed" ? "alreadySigned" : "invalidLink");
  }
  try {
    const row = await portalWaiver(session, waiver.id);
    if (row) await signedWaiverPdf(row);
  } catch (cause) {
    // The signature is already saved; the PDF is made again on the first download.
    console.error("signed PDF", cause);
  }
  revalidatePath("/jobs", "layout");
  revalidatePath("/bills", "layout");
  revalidatePath("/v/[token]", "page");
  return { ok: true };
}
