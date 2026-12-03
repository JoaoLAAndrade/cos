import { findByToken, orderState, pdfName, signedPdf, unsignedPdf } from "@/lib/change-orders/server";
import { pdfResponse } from "@/lib/signing/server";

export async function GET(_: Request, { params }: RouteContext<"/co/[token]/pdf">) {
  const order = await findByToken((await params).token);
  const state = order && orderState(order);
  if (!order || (state !== "open" && state !== "accepted")) return new Response("Not found", { status: 404 });
  return pdfResponse(await (state === "accepted" ? signedPdf(order) : unsignedPdf(order)), pdfName(order));
}
