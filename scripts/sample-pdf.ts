// npx tsx scripts/sample-pdf.ts — writes example documents to tmp/ for a visual check.
import { mkdirSync, writeFileSync } from "node:fs";
import { renderChangeOrderPdf, renderInvoicePdf, renderProposalPdf } from "../src/lib/pdf/render";
import { changeOrder, invoice, logoPng, proposal } from "../src/lib/pdf/sample-data";

async function main() {
  mkdirSync("tmp", { recursive: true });
  const assets = { logoImage: logoPng };
  const signature = { name: "Jane Client", signedAt: new Date().toISOString() };
  writeFileSync("tmp/sample-proposal.pdf", await renderProposalPdf(proposal(), signature, assets));
  writeFileSync("tmp/sample-change-order.pdf", await renderChangeOrderPdf(changeOrder(), undefined, assets));
  writeFileSync("tmp/sample-invoice.pdf", await renderInvoicePdf(invoice(), assets));
}

main();
