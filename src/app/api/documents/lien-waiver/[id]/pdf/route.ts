import { getMembership } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { signedWaiverPdf, waiverPdfName } from "@/lib/lien-waivers/server";
import { pdfResponse } from "@/lib/signing/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";

/** Download inside the app. Only a signed waiver has a document; one signed on paper is an attached file. */
export async function GET(_: Request, { params }: RouteContext<"/api/documents/lien-waiver/[id]/pdf">) {
  const { orgId, role } = await getMembership();
  const { id } = await params;
  const outgoing = can(role, "waivers.outgoing.prepare");
  if (!(outgoing || can(role, "waivers.incoming.read")) || !isUuid(id)) return new Response("Not found", { status: 404 });
  const supabase = await createServerSupabase();
  // Read as the user: the database hides other companies, and outgoing waivers from project managers.
  const { data, error } = await supabase.from("lien_waivers").select("*").eq("organization_id", orgId).eq("id", id).maybeSingle();
  if (error) return new Response("Unavailable", { status: 500 });
  if (!data?.signed_pdf_path) return new Response("Not found", { status: 404 });
  return pdfResponse(await signedWaiverPdf(data), waiverPdfName(data));
}
