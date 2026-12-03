import { describe, expect, it } from "vitest";
import { parseCatalogForm } from "./catalog";

const base = { name: "LVP", costType: "material", unit: "box", unitCost: "59.00", markupPercent: "30" };
const form = (values: Record<string, string> = {}) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({ ...base, ...values })) data.set(key, value);
  return data;
};
const code = "3f2b8c1e-9a4d-4f6b-8c2a-1d5e7f9a0b3c";

describe("catalog item form", () => {
  it("turns money into cents, percent into basis points and blanks into null", () => {
    const parsed = parseCatalogForm(form({ name: "  LVP ", unitCost: "$1,234.5", description: " " }));
    expect(parsed).toEqual({
      ok: true,
      input: {
        name: "LVP",
        description: null,
        costType: "material",
        unit: "box",
        unitCostCents: 123450,
        markupBp: 3000,
        costCodeId: null,
        taxable: false,
        coverageSqftPerUnit: null,
      },
    });
  });

  it("reads the checkbox, the cost code and the coverage", () => {
    const parsed = parseCatalogForm(form({ taxable: "on", costCodeId: code, coverage: "23.64" }));
    expect(parsed).toMatchObject({ ok: true, input: { taxable: true, costCodeId: code, coverageSqftPerUnit: 23.64 } });
  });

  it.each([
    ["150", 15000],
    ["12.5%", 1250],
    ["0", 0],
    ["1000", 100000],
  ])("accepts markup %s", (markupPercent, markupBp) => {
    expect(parseCatalogForm(form({ markupPercent }))).toMatchObject({ ok: true, input: { markupBp } });
  });

  it.each([
    [{ name: " " }, "nameRequired"],
    [{ unitCost: "" }, "invalidCost"],
    [{ unitCost: "-1" }, "invalidCost"],
    [{ unitCost: "1.234" }, "invalidCost"],
    [{ unitCost: "100,000,000" }, "invalidCost"],
    [{ markupPercent: "" }, "invalidMarkup"],
    [{ markupPercent: "-5" }, "invalidMarkup"],
    [{ markupPercent: "1000.01" }, "invalidMarkup"],
    [{ coverage: "0" }, "invalidCoverage"],
    [{ coverage: "1.2345" }, "invalidCoverage"],
    [{ coverage: "abc" }, "invalidCoverage"],
    [{ unit: "yard" }, "invalidInput"],
    [{ costType: "magic" }, "invalidInput"],
    [{ costCodeId: "x" }, "invalidInput"],
  ])("rejects %o", (values, error) => {
    expect(parseCatalogForm(form(values))).toEqual({ ok: false, error });
  });
});
