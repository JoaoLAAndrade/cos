import { describe, expect, it } from "vitest";
import { depositAmount, finalAmount, invoiceStatus, validatePayment } from "./calc";

describe("depositAmount", () => {
  it("rounds half-up to the cent", () => {
    expect(depositAmount(1000001, 5000)).toBe(500001);
  });

  it("rejects a percentage outside 0-100% and a negative contract", () => {
    expect(() => depositAmount(1000, -1)).toThrow(RangeError);
    expect(() => depositAmount(1000, 10001)).toThrow(RangeError);
    expect(() => depositAmount(-1, 5000)).toThrow(RangeError);
  });
});

describe("finalAmount", () => {
  it("is the contract minus the deposit", () => {
    expect(finalAmount(1000001, 500001)).toBe(500000);
  });

  it("never goes negative", () => {
    expect(() => finalAmount(1000, 1001)).toThrow(RangeError);
    expect(() => finalAmount(1000, -1)).toThrow(RangeError);
  });
});

describe("invoiceStatus", () => {
  const base = { totalCents: 1000, paidCents: 0, voided: false, sent: true };

  it("follows the money", () => {
    expect(invoiceStatus(base)).toBe("sent");
    expect(invoiceStatus({ ...base, paidCents: 400 })).toBe("partially_paid");
    expect(invoiceStatus({ ...base, paidCents: 1000 })).toBe("paid");
  });

  it("is draft until sent, unless money already arrived", () => {
    expect(invoiceStatus({ ...base, sent: false })).toBe("draft");
    expect(invoiceStatus({ ...base, sent: false, paidCents: 400 })).toBe("partially_paid");
    expect(invoiceStatus({ ...base, totalCents: 0 })).toBe("sent");
  });

  it("voided wins over everything", () => {
    expect(invoiceStatus({ ...base, voided: true })).toBe("void");
    expect(invoiceStatus({ ...base, voided: true, paidCents: 1000 })).toBe("void");
  });
});

describe("validatePayment", () => {
  it("rejects zero and negative amounts", () => {
    expect(validatePayment(1000, 0)).toEqual({ ok: false, reason: "non_positive" });
    expect(validatePayment(1000, -5)).toEqual({ ok: false, reason: "non_positive" });
  });

  it("rejects more than the balance", () => {
    expect(validatePayment(1000, 1001)).toEqual({ ok: false, reason: "exceeds_balance" });
    expect(validatePayment(0, 1)).toEqual({ ok: false, reason: "exceeds_balance" });
  });

  it("accepts a partial or exact payment", () => {
    expect(validatePayment(1000, 1)).toEqual({ ok: true });
    expect(validatePayment(1000, 1000)).toEqual({ ok: true });
  });

  it("throws on values that are not whole cents", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 10.5]) {
      expect(() => validatePayment(1000, bad)).toThrow(RangeError);
      expect(() => validatePayment(bad, 10)).toThrow(RangeError);
    }
  });
});
