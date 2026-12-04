import "server-only";
import { renderLienWaiverPdf } from "@/lib/pdf/render";
import { todayIn } from "@/lib/proposals/rules";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { fillGaWaiver } from "./fill";
import { waiverFieldsOf } from "./outgoing";

export type Waiver = Database["public"]["Tables"]["lien_waivers"]["Row"];

export const waiverPdfName = (waiver: Pick<Waiver, "id" | "form">) => `lien-waiver-${waiver.form}-${waiver.id.slice(0, 8)}.pdf`;

async function timeZoneOf(orgId: string) {
  const org = await createAdminSupabase().from("organizations").select("timezone").eq("id", orgId).single();
  if (org.error) throw new Error(`company unavailable: ${org.error.message}`);
  return org.data.timezone;
}

/**
 * The PDF of a signed waiver. It is made and stored once, at the path the database
 * fixed; if that failed right after the signature, the next download makes it
 * from the frozen row. The caller has already checked who is asking.
 */
export async function signedWaiverPdf(waiver: Waiver): Promise<Uint8Array> {
  const admin = createAdminSupabase();
  const documents = admin.storage.from("documents");
  const stored = await documents.download(waiver.signed_pdf_path!);
  if (!stored.error) return new Uint8Array(await stored.data.arrayBuffer());

  const image = await admin.storage.from("signatures").download(waiver.signature_path!);
  if (image.error) throw new Error(`signature unavailable: ${image.error.message}`);
  const signedOn = todayIn(await timeZoneOf(waiver.organization_id), new Date(waiver.signed_at!));
  const bytes = await renderLienWaiverPdf(fillGaWaiver(waiver.form, waiverFieldsOf(waiver, signedOn, waiver.signer_name!)), {
    imagePng: new Uint8Array(await image.data.arrayBuffer()),
  });
  const uploaded = await documents.upload(waiver.signed_pdf_path!, Buffer.from(bytes), { contentType: "application/pdf" });
  if (!uploaded.error) return bytes;
  // An existing file wins: a signed document is never overwritten.
  const winner = await documents.download(waiver.signed_pdf_path!);
  if (winner.error) throw new Error(`signed document not stored: ${uploaded.error.message}`);
  return new Uint8Array(await winner.data.arrayBuffer());
}
