import { findByToken, pdfName, publicInvoice } from "@/lib/invoicing/server";
import { renderInvoicePdf } from "@/lib/pdf/render";
import { loadLogo, pdfResponse } from "@/lib/signing/server";

export async function GET(_: Request, { params }: RouteContext<"/i/[token]/pdf">) {
  const invoice = await findByToken((await params).token);
  if (!invoice) return new Response("Not found", { status: 404 });
  const { snapshot } = await publicInvoice(invoice);
  return pdfResponse(await renderInvoicePdf(snapshot, { logoImage: await loadLogo(snapshot) }), pdfName(invoice));
}
