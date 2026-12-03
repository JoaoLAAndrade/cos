import { describe, expect, it } from "vitest";
import { billMatches, type BillStatus, billStatusAfter, payBlockDetail, poOverbilled, validateBillPayment } from "./rules";

const bill = { status: "approved" as const, amountCents: 1000, paidCents: 0 };

describe("billStatusAfter", () => {
  it("follows what was paid", () => {
    expect(billStatusAfter(1000, 0)).toBe("approved");
    expect(billStatusAfter(1000, 999)).toBe("partially_paid");
    expect(billStatusAfter(1000, 1000)).toBe("paid");
  });
});

describe("validateBillPayment", () => {
  it("accepts up to the balance of an approved or partially paid bill", () => {
    expect(validateBillPayment(bill, 1000, null)).toBe("ok");
    expect(validateBillPayment({ ...bill, status: "partially_paid", paidCents: 400 }, 600, null)).toBe("ok");
  });

  it("refuses a bill that is not approved", () => {
    for (const status of ["submitted", "rejected", "paid", "void"] as const) {
      expect(validateBillPayment({ ...bill, status }, 1, null), status).toBe("not_approved");
    }
  });

  it("refuses more than the balance", () => {
    expect(validateBillPayment({ ...bill, status: "partially_paid", paidCents: 400 }, 601, null)).toBe("over_balance");
  });

  it("passes the compliance block on", () => {
    expect(validateBillPayment(bill, 1, "no_w9")).toBe("no_w9");
    expect(validateBillPayment(bill, 1, "coi_expired")).toBe("coi_expired");
  });
});

describe("poOverbilled", () => {
  it("warns only above the order total", () => {
    expect(poOverbilled(1000, 1000)).toBe(false);
    expect(poOverbilled(1000, 1001)).toBe(true);
  });
});

describe("billMatches", () => {
  const today = "2026-12-03";
  const on = (status: BillStatus, dueOn: string | null) => ({ status, dueOn });

  it("keeps in 'due7' only unpaid bills due from today to seven days ahead", () => {
    expect(billMatches(on("submitted", "2026-12-03"), "due7", today)).toBe(true);
    expect(billMatches(on("approved", "2026-12-10"), "due7", today)).toBe(true);
    expect(billMatches(on("approved", "2026-12-11"), "due7", today)).toBe(false);
    expect(billMatches(on("approved", "2026-12-02"), "due7", today)).toBe(false);
    expect(billMatches(on("paid", "2026-12-05"), "due7", today)).toBe(false);
    expect(billMatches(on("approved", null), "due7", today)).toBe(false);
  });

  it("separates overdue, waiting, to pay, paid and open", () => {
    expect(billMatches(on("partially_paid", "2026-12-02"), "overdue", today)).toBe(true);
    expect(billMatches(on("void", "2026-12-02"), "overdue", today)).toBe(false);
    expect(billMatches(on("submitted", null), "waiting", today)).toBe(true);
    expect(billMatches(on("approved", null), "waiting", today)).toBe(false);
    expect(billMatches(on("partially_paid", null), "topay", today)).toBe(true);
    expect(billMatches(on("submitted", null), "topay", today)).toBe(false);
    expect(billMatches(on("paid", null), "paid", today)).toBe(true);
    expect(billMatches(on("submitted", null), "open", today)).toBe(true);
    expect(billMatches(on("rejected", null), "open", today)).toBe(false);
    expect(billMatches(on("rejected", null), "all", today)).toBe(true);
  });
});

describe("payBlockDetail", () => {
  const sub = { id: "s", type: "sub" };
  const w9 = { contact_id: "s", kind: "w9" as const, status: "accepted" as const, coverage: null, expires_on: null };
  const coi = (expires_on: string) => ({ contact_id: "s", kind: "coi" as const, status: "accepted" as const, coverage: "general_liability" as const, expires_on });

  it("says why, with the date the latest COI ran or runs out", () => {
    expect(payBlockDetail(sub, [coi("2027-01-01")], "2026-12-03")).toEqual({ reason: "no_w9" });
    expect(payBlockDetail(sub, [w9], "2026-12-03")).toEqual({ reason: "coi_missing" });
    expect(payBlockDetail(sub, [w9, coi("2026-11-01"), coi("2026-12-01")], "2026-12-03")).toEqual({ reason: "coi_expired", expiresOn: "2026-12-01" });
    expect(payBlockDetail(sub, [w9, coi("2026-12-10")], "2026-12-11")).toEqual({ reason: "coi_expired", expiresOn: "2026-12-10" });
  });

  it("is null when the payment may go", () => {
    expect(payBlockDetail(sub, [w9, coi("2026-12-10")], "2026-12-10")).toBeNull();
    expect(payBlockDetail({ id: "v", type: "vendor" }, [], "2026-12-10")).toBeNull();
  });
});
