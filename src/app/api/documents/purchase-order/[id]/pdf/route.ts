import { getMembership } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { pdfName, purchaseOrderPdf } from "@/lib/purchasing/server";
import { pdfResponse } from "@/lib/signing/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";

/** Download inside the app. A draft has no document yet. */
export async function GET(_: Request, { params }: RouteContext<"/api/documents/purchase-order/[id]/pdf">) {
  const { orgId, role } = await getMembership();
  const { id } = await params;
  if (!can(role, "po.read") || !isUuid(id)) return new Response("Not found", { status: 404 });
  const supabase = await createServerSupabase();
  // Read as the user: another company's order is simply not there.
  const { data, error } = await supabase.from("purchase_orders").select("*").eq("organization_id", orgId).eq("id", id).maybeSingle();
  if (error) return new Response("Unavailable", { status: 500 });
  if (!data?.snapshot) return new Response("Not found", { status: 404 });
  return pdfResponse(await purchaseOrderPdf(data), pdfName(data));
}
