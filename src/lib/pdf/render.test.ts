import { PDFParse } from "pdf-parse";
import { describe, expect, it } from "vitest";
import { fillGaWaiver } from "../lien-waivers/fill";
import { GA_NOTICE } from "../lien-waivers/ga-forms";
import { renderChangeOrderPdf, renderInvoicePdf, renderLienWaiverPdf, renderProposalPdf, renderPurchaseOrderPdf } from "./render";
import { changeOrder, invoice, logoPng, proposal, purchaseOrder, waiver } from "./sample-data";

async function textOf(pdf: Uint8Array): Promise<string> {
  const parser = new PDFParse({ data: new Uint8Array(pdf) });
  try {
    return (await parser.getText()).text.replace(/\s+/g, " ");
  } finally {
    await parser.destroy();
  }
}

const startsAsPdf = (pdf: Uint8Array) => Buffer.from(pdf.subarray(0, 4)).toString("latin1") === "%PDF";
const hasImage = (pdf: Uint8Array) => Buffer.from(pdf).toString("latin1").includes("/Subtype /Image");

describe("renderProposalPdf", () => {
  it("renders the client document with items, totals, deposit and terms", async () => {
    const pdf = await renderProposalPdf(proposal());
    expect(startsAsPdf(pdf)).toBe(true);
    const text = await textOf(pdf);
    for (const expected of [
      "Proposal", "PRO-1001", "12/02/2026", "01/01/2027", "Acme Construction", "License GA-12345",
      "Jane Client", "Kitchen remodel", "Living Room", "LVP flooring", "236.4 sq ft", "$4.50", "$1,063.80",
      "Haul away debris", "Subtotal", "Sales tax", "Total", "$1,570.00", "Deposit due on acceptance (50%)",
      "$785.00", "Payment is due as invoiced.",
    ]) {
      expect(text).toContain(expected);
    }
    expect(text).not.toContain("Accepted and signed");
  });

  it("shows the signer, the New York date and the drawn signature", async () => {
    const pdf = await renderProposalPdf(proposal(), {
      name: "Maria Oliveira",
      // 01:30 UTC is still the previous day in New York.
      signedAt: "2026-12-04T01:30:00Z",
      imagePng: logoPng,
    });
    const text = await textOf(pdf);
    expect(text).toContain("Accepted and signed electronically by Maria Oliveira on 12/03/2026");
    expect(hasImage(pdf)).toBe(true);
  });

  it("keeps an English document free of Portuguese words", async () => {
    const text = await textOf(await renderProposalPdf(proposal()));
    expect(text).not.toMatch(/Proposta|Cliente:|Obra|Imposto|Descrição/);
  });

  it("follows the snapshot language when it is pt-BR", async () => {
    const text = await textOf(await renderProposalPdf({ ...proposal(), language: "pt-BR" }));
    expect(text).toContain("Proposta");
    expect(text).toContain("Descrição");
    expect(text).toContain("$1,570.00");
  });

  it("embeds the company logo when given and ignores an unsupported file", async () => {
    expect(hasImage(await renderProposalPdf(proposal()))).toBe(false);
    expect(hasImage(await renderProposalPdf(proposal(), undefined, { logoImage: logoPng }))).toBe(true);
    const webp = new TextEncoder().encode("RIFF0000WEBPVP8 ");
    const pdf = await renderProposalPdf(proposal(), undefined, { logoImage: webp });
    expect(hasImage(pdf)).toBe(false);
    expect(await textOf(pdf)).toContain("Acme Construction");
  });

  it("paginates a long proposal without losing lines", async () => {
    const long = proposal();
    long.looseLines = Array.from({ length: 90 }, (_, i) => ({
      description: `Extra item ${i + 1}`, qty: 1, unit: "each" as const, unitPriceCents: 100, amountCents: 100,
    }));
    const text = await textOf(await renderProposalPdf(long));
    expect(text).toContain("Extra item 90");
    expect(text).toMatch(/Page 2 of \d/);
  });
});

describe("renderChangeOrderPdf", () => {
  it("renders the description, lines, total and signature", async () => {
    const pdf = await renderChangeOrderPdf(changeOrder(), { name: "Jane Client", signedAt: "2026-12-10T15:00:00Z" });
    expect(startsAsPdf(pdf)).toBe(true);
    const text = await textOf(pdf);
    for (const expected of ["Change Order", "CO-1001", "Add a closet in the hallway.", "Extra closet", "$1,200.00", "Jane Client on 12/10/2026"]) {
      expect(text).toContain(expected);
    }
    expect(text).not.toContain("Deposit due");
  });
});

describe("renderInvoicePdf", () => {
  it("renders kind, dates, tax, amount paid and balance due", async () => {
    const pdf = await renderInvoicePdf(invoice());
    expect(startsAsPdf(pdf)).toBe(true);
    const text = await textOf(pdf);
    for (const expected of [
      "Deposit Invoice", "INV-1001", "12/02/2026", "12/16/2026", "Deposit - PRO-1001",
      "$750.00", "$35.00", "$785.00", "Amount paid", "$300.00", "Balance due", "$485.00",
    ]) {
      expect(text).toContain(expected);
    }
  });
});

describe("renderPurchaseOrderPdf", () => {
  it("renders the work order with number, vendor, scope, unit cost and total", async () => {
    const pdf = await renderPurchaseOrderPdf(purchaseOrder());
    expect(startsAsPdf(pdf)).toBe(true);
    const text = await textOf(pdf);
    for (const expected of [
      "Work Order", "PO-1001", "12/03/2026", "VENDOR", "Ana Tile LLC", "Kitchen remodel",
      "Set the porcelain tile", "Tile setting", "220 sq ft", "Unit cost", "$3.50", "$770.00", "Total",
    ]) {
      expect(text).toContain(expected);
    }
    expect(text).not.toMatch(/Unit price|PREPARED FOR|Sales tax|Accepted and signed/);
  });

  it("titles a purchase order and shows the signature", async () => {
    const pdf = await renderPurchaseOrderPdf(
      { ...purchaseOrder(), kind: "purchase_order", scope: null },
      { name: "Ana Lima", signedAt: "2026-12-04T15:00:00Z", imagePng: logoPng },
    );
    const text = await textOf(pdf);
    expect(text).toContain("Purchase Order");
    expect(text).toContain("Accepted and signed electronically by Ana Lima on 12/04/2026");
    expect(text).not.toContain("SCOPE OF WORK");
    expect(hasImage(pdf)).toBe(true);
  });
});

describe("renderLienWaiverPdf", () => {
  const flat = (text: string) => text.replace(/\s+/g, " ").trim();

  async function pagesOf(pdf: Uint8Array): Promise<string[]> {
    const parser = new PDFParse({ data: new Uint8Array(pdf) });
    try {
      return (await parser.getText()).pages.map((page) => flat(page.text));
    } finally {
      await parser.destroy();
    }
  }

  it("pdf contains NOTICE", async () => {
    for (const form of ["interim", "final"] as const) {
      const doc = fillGaWaiver(form, waiver());
      const pdf = await renderLienWaiverPdf(doc);
      expect(startsAsPdf(pdf)).toBe(true);
      const pages = await pagesOf(pdf);
      // an ordinary waiver is a single Letter page
      expect(pages).toHaveLength(1);
      expect(pages[0]).toContain(flat(GA_NOTICE));
      expect(pages[0]).toContain(doc.title);
      for (const paragraph of doc.paragraphs) expect(pages[0]).toContain(flat(paragraph));
      expect(pages[0]).toContain("$12,345.67");
      expect(Buffer.from(pdf).toString("latin1")).toContain("/MediaBox [0 0 612 792]");
      expect(hasImage(pdf)).toBe(false);
    }
  });

  it("draws the signature", async () => {
    expect(hasImage(await renderLienWaiverPdf(fillGaWaiver("final", waiver()), { imagePng: logoPng }))).toBe(true);
  });

  it("never leaves the NOTICE alone on a page, however long the description", async () => {
    for (const lines of [4, 8, 12, 16, 20, 30]) {
      const propertyDescription = Array.from({ length: lines }, () => "ALL THAT TRACT OR PARCEL OF LAND LYING IN LAND LOT 1").join("; ");
      const pages = await pagesOf(await renderLienWaiverPdf(fillGaWaiver("interim", { ...waiver(), propertyDescription }), { imagePng: logoPng }));
      const withNotice = pages.filter((page) => page.includes("NOTICE: WHEN YOU EXECUTE"));
      expect(withNotice, `${lines} lines`).toHaveLength(1);
      expect(withNotice[0]).toContain(flat(GA_NOTICE));
      expect(withNotice[0]).toContain("(SEAL)");
      expect(withNotice[0]).toContain("(ADDRESS)");
    }
  });
});
