import { describe, expect, it } from "vitest";
import { billStatusAfter, poOverbilled, validateBillPayment } from "./rules";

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
