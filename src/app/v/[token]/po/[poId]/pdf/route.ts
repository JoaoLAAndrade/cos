import { portalOrder, resolvePortal } from "@/lib/portal/server";
import { pdfName, purchaseOrderPdf } from "@/lib/purchasing/server";
import { pdfResponse } from "@/lib/signing/server";

export async function GET(_: Request, { params }: RouteContext<"/v/[token]/po/[poId]/pdf">) {
  const { token, poId } = await params;
  const session = await resolvePortal(token);
  const order = session && (await portalOrder(session, poId));
  if (!order) return new Response("Not found", { status: 404 });
  return pdfResponse(await purchaseOrderPdf(order), pdfName(order));
}
