import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fillGaWaiver, type WaiverFields } from "./fill";
import { GA_FINAL_TITLE, GA_FORM_TEXT_VERSION, GA_INTERIM_TITLE, GA_NOTICE } from "./ga-forms";

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

const spec = readFileSync("docs/specs/2026-12-03-fase-2-design.md", "utf8");

/** The fenced block under a heading of spec §8, with its blanks filled in order (null keeps the blank). */
function specForm(heading: string, values: (string | null)[]): string {
  const block = new RegExp(`### ${heading}[\\s\\S]*?\`\`\`\\r?\\n([\\s\\S]*?)\`\`\``).exec(spec)?.[1];
  if (!block) throw new Error(`no form under ${heading}`);
  let used = 0;
  const filled = block.replace(/_{4,}/g, (blank) => values[used++] ?? blank);
  expect(used).toBe(values.length);
  return normalize(filled);
}

const fields: WaiverFields = {
  signCounty: "SIGNCOUNTY",
  contractorName: "CONTRACTOR",
  workDescription: "WORK",
  projectTitle: "PROJECT",
  city: "CITY",
  propertyCounty: "PCOUNTY",
  ownerName: "OWNER",
  propertyDescription: "PROPERTY",
  amountCents: 1234567,
  throughDate: "2026-11-30",
  signedOn: "2026-12-03",
  signerName: "SIGNER",
  signerCompany: "COMPANY",
  signerAddress: "ADDRESS-VALUE",
};

const head = ["SIGNCOUNTY", "CONTRACTOR", "WORK", "PROJECT", "CITY", "PCOUNTY", "OWNER", "PROPERTY", "12,345.67"];
const tail = ["3", "December", "2026", null, "SIGNER, COMPANY", null, "ADDRESS-VALUE"];

const whole = (doc: ReturnType<typeof fillGaWaiver>) => normalize([doc.title, ...doc.paragraphs, doc.notice].join("\n"));

describe("Georgia statutory forms", () => {
  it("ga forms match spec text exactly", () => {
    expect(whole(fillGaWaiver("interim", fields))).toBe(specForm("8\\.1", [...head, "11/30/2026", ...tail]));
    expect(whole(fillGaWaiver("final", fields))).toBe(specForm("8\\.2", [...head, ...tail]));
  });

  it("names the forms and the version of the law", () => {
    expect(GA_FORM_TEXT_VERSION).toBe("ga-44-14-366-2021");
    expect(GA_INTERIM_TITLE).toBe("WAIVER AND RELEASE OF LIEN AND PAYMENT BOND RIGHTS UPON INTERIM PAYMENT");
    expect(GA_FINAL_TITLE).toBe("WAIVER AND RELEASE OF LIEN AND PAYMENT BOND RIGHTS UPON FINAL PAYMENT");
  });

  it("notice says 90 DAYS and § 44-14-366", () => {
    expect(GA_NOTICE).toMatch(/^NOTICE: WHEN YOU EXECUTE/);
    expect(GA_NOTICE).toContain("SUCH PAYMENT, 90 DAYS AFTER THE DATE STATED ABOVE");
    expect(GA_NOTICE).toContain("O.C.G.A. § 44-14-366.");
    expect(GA_NOTICE).toBe(GA_NOTICE.toUpperCase());
  });

  // SB 315 (2020) struck these words; a plain text copy of the bill still shows them.
  it("notice drops the words struck by the 2020 law", () => {
    expect(GA_NOTICE).toContain("UNLESS YOU FILE AN AFFIDAVIT OF NONPAYMENT PRIOR TO THE EXPIRATION OF SUCH 90 DAY PERIOD.");
    expect(GA_NOTICE).toContain("THIS NOTICE LANGUAGE ON THE FORM SHALL RENDER");
    expect(GA_NOTICE).not.toMatch(/CLAIM OF LIEN PRIOR|FACE OF THE|60 DAY|BEEN PAID IN FULL/);
    for (const form of ["interim", "final"] as const) expect(fillGaWaiver(form, fields).notice).toBe(GA_NOTICE);
  });
});
