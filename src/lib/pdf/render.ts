// Server only: turns a frozen document snapshot into PDF bytes.
import { type DocumentProps, renderToBuffer } from "@react-pdf/renderer";
import { createElement, type ReactElement } from "react";
import type { ChangeOrderSnapshot, InvoiceSnapshot, ProposalSnapshot } from "../documents/snapshot";
import type { FilledWaiver } from "../lien-waivers/fill";
import type { PurchaseOrderSnapshot } from "../purchasing/snapshot";
import { ChangeOrderPdf } from "./change-order-pdf";
import { InvoicePdf } from "./invoice-pdf";
import type { Assets, Signature } from "./layout";
import { LienWaiverPdf } from "./lien-waiver-pdf";
import { ProposalPdf } from "./proposal-pdf";
import { PurchaseOrderPdf } from "./purchase-order-pdf";

export type { Assets, Signature };

async function render(element: ReactElement): Promise<Uint8Array> {
  // Each component returns a <Document>; the library types only accept the element itself.
  return new Uint8Array(await renderToBuffer(element as ReactElement<DocumentProps>));
}

export function renderProposalPdf(s: ProposalSnapshot, signature?: Signature, assets?: Assets) {
  return render(createElement(ProposalPdf, { s, signature, assets }));
}

export function renderChangeOrderPdf(s: ChangeOrderSnapshot, signature?: Signature, assets?: Assets) {
  return render(createElement(ChangeOrderPdf, { s, signature, assets }));
}

export function renderInvoicePdf(s: InvoiceSnapshot, assets?: Assets) {
  return render(createElement(InvoicePdf, { s, assets }));
}

export function renderPurchaseOrderPdf(s: PurchaseOrderSnapshot, signature?: Signature, assets?: Assets) {
  return render(createElement(PurchaseOrderPdf, { s, signature, assets }));
}

export function renderLienWaiverPdf(doc: FilledWaiver, signature?: { imagePng?: Uint8Array }) {
  return render(createElement(LienWaiverPdf, { doc, imagePng: signature?.imagePng }));
}
