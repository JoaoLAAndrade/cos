import { getActiveOrgId } from "@/lib/auth/active-org";
import { pdfName, signedPdf, unsignedPdf } from "@/lib/proposals/server";
import { pdfResponse } from "@/lib/signing/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";

/** Download inside the app: the signed copy once accepted. */
export async function GET(_: Request, { params }: RouteContext<"/api/documents/proposal/[id]/pdf">) {
  const orgId = await getActiveOrgId();
  const { id } = await params;
  if (!isUuid(id)) return new Response("Not found", { status: 404 });
  const supabase = await createServerSupabase();
  // Read as the user: another company's proposal is simply not there.
  const { data, error } = await supabase.from("proposals").select("*").eq("organization_id", orgId).eq("id", id).maybeSingle();
  if (error) return new Response("Unavailable", { status: 500 });
  if (!data) return new Response("Not found", { status: 404 });
  return pdfResponse(await (data.status === "accepted" ? signedPdf(data) : unsignedPdf(data)), pdfName(data));
}
