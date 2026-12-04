import { describe, expect, it } from "vitest";
import { build1099Report, NEC_THRESHOLD_CENTS, necThresholdCents, report1099Csv } from "./report-1099";

const sub = (id: string, name = id) => ({
  id,
  type: "sub",
  name,
  companyName: null,
  addressLine1: "1 Peach St",
  addressLine2: null,
  city: "Marietta",
  state: "GA",
  zip: "30060",
});

const w9 = (contactId: string, extra: Partial<Parameters<typeof build1099Report>[3][number]> = {}) => ({
  contactId,
  status: "accepted",
  receivedOn: "2026-01-10",
  legalName: "Floor Guys LLC",
  businessName: "Floor Guys",
  tinType: "ein" as const,
  tinLast4: "0042",
  classification: "llc_p" as const,
  ...extra,
});

const pay = (contactId: string, amountCents: number, paidOn = "2026-06-15", method = "check") => ({ contactId, amountCents, paidOn, method });

describe("1099-NEC report", () => {
  it("adds up what each sub was paid, with the W-9 data and the contact address", () => {
    const rows = build1099Report(2026, [pay("a", 150000), pay("a", 60000, "2026-07-01", "zelle")], [sub("a")], [w9("a")]);
    expect(rows).toEqual([
      {
        contactId: "a",
        legalName: "Floor Guys LLC",
        businessName: "Floor Guys",
        address: "1 Peach St, Marietta, GA 30060",
        tinType: "ein",
        tinLast4: "0042",
        classification: "llc_p",
        totalCents: 210000,
        needs1099: true,
        corpLikelyExempt: false,
        missingW9: false,
      },
    ]);
  });

  it("excludes card payments", () => {
    const rows = build1099Report(2026, [pay("a", 100000), pay("a", 900000, "2026-06-15", "card"), pay("b", 500000, "2026-06-15", "card")], [sub("a"), sub("b")], []);
    expect(rows.map((r) => [r.contactId, r.totalCents, r.needs1099])).toEqual([["a", 100000, false]]);
  });

  it("only counts subs", () => {
    const rows = build1099Report(2026, [pay("v", 500000)], [{ ...sub("v"), type: "vendor" }], []);
    expect(rows).toEqual([]);
  });

  it("payment on 12/31 counts in that year, 01/01 in next", () => {
    const payments = [pay("a", 100, "2025-12-31"), pay("a", 20, "2026-01-01"), pay("a", 3, "2026-12-31"), pay("a", 4000, "2027-01-01")];
    expect(build1099Report(2025, payments, [sub("a")], [])[0].totalCents).toBe(100);
    expect(build1099Report(2026, payments, [sub("a")], [])[0].totalCents).toBe(23);
    expect(build1099Report(2027, payments, [sub("a")], [])[0].totalCents).toBe(4000);
  });

  it("2026 threshold is 2000.00", () => {
    expect(NEC_THRESHOLD_CENTS).toEqual({ 2025: 60000, 2026: 200000 });
    const needs = (year: number, cents: number) => build1099Report(year, [pay("a", cents, `${year}-03-01`)], [sub("a")], [])[0].needs1099;
    expect(needs(2026, 199999)).toBe(false);
    expect(needs(2026, 200000)).toBe(true);
    expect(needs(2025, 59999)).toBe(false);
    expect(needs(2025, 60000)).toBe(true);
  });

  it("a year without an entry uses the nearest earlier one", () => {
    expect(necThresholdCents(2028)).toBe(200000);
    expect(necThresholdCents(2024)).toBe(60000);
  });

  it("c_corp flagged likely exempt", () => {
    const flag = (classification: "c_corp" | "s_corp" | "llc_c" | "llc_s" | "llc_p" | "individual") =>
      build1099Report(2026, [pay("a", 300000)], [sub("a")], [w9("a", { classification })])[0].corpLikelyExempt;
    expect(["c_corp", "s_corp", "llc_c", "llc_s"].map((c) => flag(c as "c_corp"))).toEqual([true, true, true, true]);
    expect([flag("llc_p"), flag("individual")]).toEqual([false, false]);
  });

  it("sub without w9 flagged", () => {
    const waiting = w9("a", { status: "pending_review" });
    const [row] = build1099Report(2026, [pay("a", 300000)], [{ ...sub("a", "Joe Floors"), companyName: "JF" }], [waiting]);
    expect(row).toMatchObject({ missingW9: true, legalName: "Joe Floors", businessName: "JF", tinType: null, tinLast4: null, classification: null, corpLikelyExempt: false });
  });

  it("takes the most recently received accepted W-9", () => {
    const docs = [w9("a", { receivedOn: "2026-01-10", legalName: "Old" }), w9("a", { receivedOn: "2026-05-10", legalName: "New" })];
    expect(build1099Report(2026, [pay("a", 1)], [sub("a")], docs)[0].legalName).toBe("New");
  });

  it("csv masks the TIN, keeps its leading zeros and is safe to open in a spreadsheet", () => {
    const rows = build1099Report(
      2026,
      [pay("a", 210050), pay("b", 100)],
      [sub("a"), sub("b", "=cmd")],
      [w9("a", { classification: "c_corp", legalName: "Floor, Inc" })],
    );
    expect(report1099Csv(2026, rows).split("\r\n")).toEqual([
      "year,legal_name,business_name,address,tin_type,tin,classification,total_paid,needs_1099,likely_exempt_corporation,missing_w9",
      `2026,'=cmd,,"1 Peach St, Marietta, GA 30060",,,,1.00,no,no,yes`,
      `2026,"Floor, Inc",Floor Guys,"1 Peach St, Marietta, GA 30060",EIN,XX-XXX0042,c_corp,2100.50,yes,yes,no`,
      "",
    ]);
    const ssn = build1099Report(2026, [pay("a", 1)], [sub("a")], [w9("a", { tinType: "ssn" as never })]);
    expect(report1099Csv(2026, ssn)).toContain(",SSN,XXX-XX-0042,");
  });
});
