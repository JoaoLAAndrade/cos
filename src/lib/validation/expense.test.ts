import { describe, expect, it } from "vitest";
import { parseExpenseForm } from "./expense";

const form = (values: Record<string, string> = {}) => {
  const data = new FormData();
  const base = { spentOn: "2026-12-02", vendorId: "", costType: "material", costCodeId: "", description: " Thinset ", amount: "$1,234.50" };
  for (const [key, value] of Object.entries({ ...base, ...values })) data.set(key, value);
  return data;
};

describe("parseExpenseForm", () => {
  it("reads money as cents and empty choices as null", () => {
    expect(parseExpenseForm(form())).toEqual({
      ok: true,
      input: { spentOn: "2026-12-02", vendorId: null, costType: "material", costCodeId: null, description: "Thinset", amountCents: 123450 },
    });
  });

  it.each([
    [{ amount: "0" }, "nonPositive"],
    [{ amount: "-3" }, "nonPositive"],
    [{ amount: "abc" }, "nonPositive"],
    [{ spentOn: "" }, "invalidDate"],
    [{ description: "  " }, "descriptionRequired"],
    [{ costType: "x" }, "invalidInput"],
    [{ vendorId: "1" }, "invalidInput"],
  ] as [Record<string, string>, string][])("refuses %o", (values, error) => {
    expect(parseExpenseForm(form(values))).toEqual({ ok: false, error });
  });
});
