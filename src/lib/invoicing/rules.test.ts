import { describe, expect, it } from "vitest";
import { draftInvoiceSchema, finalInvoiceAmounts, invoiceSnapshot, parsePaymentForm, paymentSchema } from "./rules";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const valid = { amount: "1,000.50", method: "zelle", paidOn: "2026-12-02", reference: " #42 " };

describe("finalInvoiceAmounts", () => {
  it("bills the rest of the contract and the rest of the tax", () => {
    expect(finalInvoiceAmounts(157000, 7000, { totalCents: 78501, taxCents: 3500 })).toEqual({
      subtotalCents: 74999,
      taxCents: 3500,
      totalCents: 78499,
    });
  });

  it("refuses a deposit above the contract", () => {
    expect(() => finalInvoiceAmounts(1000, 0, { totalCents: 1001, taxCents: 0 })).toThrow(RangeError);
  });

  it("never gives more tax than the amount", () => {
    expect(finalInvoiceAmounts(1000, 500, { totalCents: 900, taxCents: 0 })).toEqual({ subtotalCents: 0, taxCents: 100, totalCents: 100 });
  });
});

describe("payment input", () => {
  it("reads US money and trims the reference", () => {
    expect(parsePaymentForm(form(valid))).toEqual({
      ok: true,
      input: { amountCents: 100050, method: "zelle", paidOn: "2026-12-02", reference: "#42" },
    });
  });

  it.each(["", "abc", "-5", "1.999"])("refuses the amount %j", (amount) => {
    expect(parsePaymentForm(form({ ...valid, amount }))).toEqual({ ok: false, error: "nonPositive" });
  });

  it("refuses an unknown method and a missing date", () => {
    expect(parsePaymentForm(form({ ...valid, method: "bitcoin" }))).toEqual({ ok: false, error: "invalidInput" });
    expect(parsePaymentForm(form({ ...valid, paidOn: "" }))).toEqual({ ok: false, error: "invalidDate" });
  });

  it("refuses fractions of a cent", () => {
    expect(paymentSchema.safeParse({ amountCents: 1.5, method: "cash", paidOn: "2026-12-02", reference: "" }).success).toBe(false);
  });
});

describe("draftInvoiceSchema", () => {
  it("accepts no due date", () => {
    expect(draftInvoiceSchema.parse({ issueDate: "2026-12-02", dueDate: "" })).toEqual({ issueDate: "2026-12-02", dueDate: null });
  });

  it("refuses a due date before the issue date", () => {
    expect(draftInvoiceSchema.safeParse({ issueDate: "2026-12-02", dueDate: "2026-12-01" }).success).toBe(false);
  });
});

describe("invoiceSnapshot", () => {
  const address = { address_line1: "1 Main", address_line2: null, city: "Atlanta", state: "GA", zip: "30301" };
  const rows = {
    org: { name: "Co", address: null, phone: null, license_number: "GA-1", logo_path: null },
    contact: { ...address, name: "Ann", email: null, phone: null },
    job: { ...address, name: "Living room" },
    invoice: {
      number: "INV-1001", kind: "deposit" as const, language: "en", issue_date: "2026-12-02", due_date: null,
      subtotal_cents: 900, tax_cents: 100, total_cents: 1000, paid_cents: 400,
    },
    lines: [{ description: "Deposit", qty: 1, unit: "each" as const, unit_price_cents: 900, amount_cents: 900 }],
  };

  it("shows the balance and falls back to the issue date", () => {
    const s = invoiceSnapshot(rows);
    expect(s.totals).toEqual({ subtotalCents: 900, taxCents: 100, totalCents: 1000, paidCents: 400, balanceCents: 600 });
    expect(s.dueOn).toBe("2026-12-02");
    expect(s.customer.address).toBe("1 Main, Atlanta, GA 30301");
    expect(s.lines).toEqual([{ description: "Deposit", qty: 1, unit: "each", unitPriceCents: 900, amountCents: 900 }]);
  });
});
