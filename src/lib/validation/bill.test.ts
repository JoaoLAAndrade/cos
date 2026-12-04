import { describe, expect, it } from "vitest";
import { parseBillForm, parseBillPaymentForm } from "./bill";

const ID = "7b0f3c1e-2a4d-4c8e-9f1a-5d6e7f8a9b0c";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const bill = {
  contactId: ID, purchaseOrderId: "", costType: "subcontractor", costCodeId: "", vendorRef: " A-17 ",
  billDate: "2026-12-03", dueOn: "", amount: "1,250.50", fileId: "",
};

describe("parseBillForm", () => {
  it("reads money in cents and blanks as null", () => {
    expect(parseBillForm(form(bill))).toEqual({
      ok: true,
      input: {
        contactId: ID, purchaseOrderId: null, costType: "subcontractor", costCodeId: null, vendorRef: "A-17",
        billDate: "2026-12-03", dueOn: null, amountCents: 125050, fileId: null,
      },
    });
  });

  it.each([
    [{ contactId: "" }, "vendorRequired"],
    [{ amount: "0" }, "nonPositive"],
    [{ amount: "abc" }, "nonPositive"],
    [{ billDate: "" }, "invalidDate"],
    [{ dueOn: "12/03/2026" }, "invalidDate"],
  ])("refuses %o", (change, error) => {
    expect(parseBillForm(form({ ...bill, ...change }))).toEqual({ ok: false, error });
  });
});

describe("parseBillPaymentForm", () => {
  const payment = { amount: "10", method: "check", paidOn: "2026-12-03", reference: "" };

  it("reads a payment", () => {
    expect(parseBillPaymentForm(form(payment))).toEqual({ ok: true, input: { amountCents: 1000, method: "check", paidOn: "2026-12-03", reference: null } });
  });

  it.each([
    [{ amount: "" }, "nonPositive"],
    [{ paidOn: "" }, "invalidDate"],
    [{ method: "gold" }, "invalidInput"],
    [{ paidOn: "2999-01-01" }, "futureDate"],
  ])("refuses %o", (change, error) => {
    expect(parseBillPaymentForm(form({ ...payment, ...change }))).toEqual({ ok: false, error });
  });
});
