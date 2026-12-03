import { proposalState } from "@/lib/proposals/rules";
import { findByToken, pdfName, pdfResponse, signedPdf, unsignedPdf } from "@/lib/proposals/server";

export async function GET(_: Request, { params }: RouteContext<"/p/[token]/pdf">) {
  const proposal = await findByToken((await params).token);
  const state = proposal && proposalState(proposal.status, proposal.expires_at);
  if (!proposal || (state !== "open" && state !== "accepted")) return new Response("Not found", { status: 404 });
  return pdfResponse(await (state === "accepted" ? signedPdf(proposal) : unsignedPdf(proposal)), pdfName(proposal));
}
