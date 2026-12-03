import { describe, expect, it } from "vitest";
import { parseComplianceForm, coiSchema, reviewSchema, w9Schema } from "./compliance";

const w9 = { receivedOn: "2026-12-03", legalName: "Ana Tile LLC", businessName: "", taxClassification: "llc_s", tinType: "ein", tinLast4: "6789", signedOn: "" };
const coi = { receivedOn: "2026-12-03", coverage: "general_liability", insurer: "", policyNumber: "123456789", expiresOn: "2027-01-01", limitCents: null };

describe("w9Schema", () => {
  it("keeps only the last 4 digits of the TIN", () => {
    const parsed = w9Schema.parse({ ...w9, tin: "12-3456789" });
    expect(parsed).toMatchObject({ tinLast4: "6789", businessName: null, signedOn: null });
    expect(parsed).not.toHaveProperty("tin");
  });

  it.each(["67890", "678", "67a9", "123456789"])("refuses %s as last 4", (tinLast4) => {
    expect(w9Schema.safeParse({ ...w9, tinLast4 }).success).toBe(false);
  });

  it.each(["123-45-6789", "123456789", "Ana 12-3456789", "123 45 6789"])("refuses a full TIN typed into a name: %s", (name) => {
    for (const field of ["legalName", "businessName"] as const) {
      const result = w9Schema.safeParse({ ...w9, [field]: name });
      expect(result.success).toBe(false);
      expect(JSON.stringify(result.error!.issues)).not.toContain("6789");
    }
  });
});

describe("coiSchema", () => {
  it("requires coverage and expiry, and accepts a numeric policy number", () => {
    expect(coiSchema.parse(coi)).toMatchObject({ insurer: null, policyNumber: "123456789", limitCents: null });
    expect(coiSchema.safeParse({ ...coi, expiresOn: "" }).success).toBe(false);
    expect(coiSchema.safeParse({ ...coi, coverage: "" }).success).toBe(false);
    expect(coiSchema.safeParse({ ...coi, limitCents: 0 }).success).toBe(false);
  });
});

describe("reviewSchema", () => {
  it("accepts or rejects, without a TIN in the reason", () => {
    expect(reviewSchema.parse({ decision: "accepted", reason: "" })).toEqual({ decision: "accepted", reason: null });
    expect(reviewSchema.safeParse({ decision: "pending_review", reason: "" }).success).toBe(false);
    expect(reviewSchema.safeParse({ decision: "rejected", reason: "wrong SSN 123-45-6789" }).success).toBe(false);
  });
});

describe("parseComplianceForm", () => {
  const form = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(values)) data.set(key, value);
    return data;
  };
  const w9 = { kind: "w9", receivedOn: "2026-12-03", legalName: "Floor Guys LLC", businessName: "", taxClassification: "llc_s", tinType: "ein", tinLast4: "6789", signedOn: "" };
  const coi = { kind: "coi", receivedOn: "2026-12-03", coverage: "general_liability", insurer: "", policyNumber: "", expiresOn: "2027-01-01", limit: "" };

  it("reads a W-9", () => {
    expect(parseComplianceForm(form(w9))).toMatchObject({ ok: true, kind: "w9", data: { tinLast4: "6789", businessName: null } });
  });

  it("reads a COI, with the limit in cents", () => {
    expect(parseComplianceForm(form({ ...coi, limit: "$1,000,000" }))).toMatchObject({ ok: true, kind: "coi", data: { limitCents: 100_000_000 } });
    expect(parseComplianceForm(form(coi))).toMatchObject({ ok: true, data: { limitCents: null } });
  });

  it.each([
    [{ ...w9, tinLast4: "56789" }, "tinLast4"],
    [{ ...w9, legalName: "" }, "legalName"],
    [{ ...w9, businessName: "123-45-6789" }, "fullTin"],
    [{ ...coi, expiresOn: "" }, "invalidDate"],
    [{ ...coi, limit: "abc" }, "invalidLimit"],
    [{ ...coi, limit: "0" }, "invalidLimit"],
    [{ ...coi, kind: "other" }, "invalidInput"],
  ])("refuses %o", (values, error) => {
    expect(parseComplianceForm(form(values))).toEqual({ ok: false, error });
  });
});
