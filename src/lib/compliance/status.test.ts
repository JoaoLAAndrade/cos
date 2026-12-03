import { describe, expect, it } from "vitest";
import { daysToCoiExpiry, complianceAlerts, payBlockReason, type ComplianceDoc } from "./status";

const TODAY = "2026-12-03";
const sub = { id: "s1", type: "sub" };
const vendor = { id: "v1", type: "vendor" };

const w9 = (over: Partial<ComplianceDoc> = {}): ComplianceDoc => ({ contact_id: "s1", kind: "w9", status: "accepted", coverage: null, expires_on: null, ...over });
const coi = (expires: string, over: Partial<ComplianceDoc> = {}): ComplianceDoc => ({
  contact_id: "s1", kind: "coi", status: "accepted", coverage: "general_liability", expires_on: expires, ...over,
});
const complete = [w9(), coi("2027-12-01"), coi("2027-12-01", { coverage: "workers_comp" })];
const kinds = (docs: ComplianceDoc[], contact = sub) => complianceAlerts(contact, docs, TODAY).map((a) => a.kind);

describe("complianceAlerts", () => {
  it("a sub with everything in order has no alerts", () => {
    expect(kinds(complete)).toEqual([]);
  });

  it("coi expiring in 30 days alerts", () => {
    const rest = [w9(), coi("2027-12-01", { coverage: "workers_comp" })];
    expect(complianceAlerts(sub, [...rest, coi("2027-01-02")], TODAY)).toEqual([{ contactId: "s1", kind: "coi_expiring" }]);
    expect(kinds([...rest, coi("2027-01-03")])).toEqual([]); // 31 days
    expect(kinds([...rest, coi(TODAY)])).toEqual(["coi_expiring"]); // still valid today
    expect(kinds([...rest, coi("2026-12-02")])).toEqual(["coi_expired"]);
  });

  it("a renewal replaces the expired policy of the same coverage", () => {
    expect(kinds([...complete, coi("2026-01-01")])).toEqual([]);
  });

  it("a sub without a general liability COI counts as expired", () => {
    expect(kinds([w9(), coi("2027-12-01", { coverage: "workers_comp" })])).toEqual(["coi_expired"]);
  });

  it("pending_review does not count as valid", () => {
    const docs = [w9({ status: "pending_review" }), coi("2027-12-01", { status: "pending_review" })];
    expect(kinds(docs).sort()).toEqual(["coi_expired", "pending_review", "w9_missing", "workers_comp_missing"]);
    expect(payBlockReason(sub, docs, TODAY)).toBe("no_w9");
    expect(payBlockReason(sub, [w9(), docs[1]], TODAY)).toBe("coi_expired");
  });

  it("rejected documents are ignored", () => {
    expect(kinds([...complete, w9({ status: "rejected" }), coi("2026-01-01", { status: "rejected", coverage: "auto" })])).toEqual([]);
    expect(payBlockReason(sub, [w9({ status: "rejected" }), coi("2027-12-01")], TODAY)).toBe("no_w9");
  });

  it("workers comp missing is alert not block", () => {
    const docs = [w9(), coi("2027-12-01")];
    expect(kinds(docs)).toEqual(["workers_comp_missing"]);
    expect(payBlockReason(sub, docs, TODAY)).toBeNull();
  });

  it("only the documents of the contact count", () => {
    expect(payBlockReason(sub, [w9({ contact_id: "other" }), coi("2027-12-01")], TODAY)).toBe("no_w9");
    expect(kinds(complete.map((d) => ({ ...d, contact_id: "other" }))).sort()).toEqual(["coi_expired", "w9_missing", "workers_comp_missing"]);
  });
});

describe("payBlockReason", () => {
  it("judges the COI on the payment date, not today", () => {
    const docs = [w9(), coi("2026-12-10")];
    expect(payBlockReason(sub, docs, "2026-12-10")).toBeNull();
    expect(payBlockReason(sub, docs, "2026-12-11")).toBe("coi_expired");
    expect(payBlockReason(sub, [w9(), coi("2026-11-30")], "2026-11-30")).toBeNull();
  });

  it("only general liability unblocks", () => {
    expect(payBlockReason(sub, [w9(), coi("2027-12-01", { coverage: "auto" })], TODAY)).toBe("coi_expired");
  });

  it("vendor is never blocked", () => {
    expect(payBlockReason(vendor, [], TODAY)).toBeNull();
    expect(complianceAlerts(vendor, [], TODAY)).toEqual([]);
  });
});

describe("daysToCoiExpiry", () => {
  const sub = { id: "c", type: "sub" };
  const coi = (expires_on: string, coverage: "general_liability" | "auto" = "general_liability") =>
    ({ contact_id: "c", kind: "coi", status: "accepted", coverage, expires_on }) as const;

  it("counts to the nearest policy still valid and within 30 days", () => {
    expect(daysToCoiExpiry(sub, [coi("2026-12-23"), coi("2026-12-13", "auto")], "2026-12-03")).toBe(10);
    expect(daysToCoiExpiry(sub, [coi("2026-12-03")], "2026-12-03")).toBe(0);
  });

  it("is null when nothing is expiring: far, past or renewed", () => {
    expect(daysToCoiExpiry(sub, [coi("2027-06-01")], "2026-12-03")).toBeNull();
    expect(daysToCoiExpiry(sub, [coi("2026-12-01")], "2026-12-03")).toBeNull();
    expect(daysToCoiExpiry(sub, [coi("2026-12-10"), coi("2027-12-10")], "2026-12-03")).toBeNull();
  });
});
