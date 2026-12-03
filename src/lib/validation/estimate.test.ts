import { describe, expect, it } from "vitest";
import { parseAreaForm, parseDecimal, parseLineForm } from "./estimate";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};

const room = { name: " Living Room ", lengthFt: "20", widthFt: "15", sqft: "", wastePercent: "10" };
const line = {
  description: "Haul away",
  costType: "other",
  unit: "each",
  qtyMode: "manual",
  manualQty: "1",
  unitCost: "$150",
  markupPercent: "20",
};

describe("parseDecimal", () => {
  it("reads US grouping and a decimal comma, and rejects the rest", () => {
    expect(parseDecimal("1,200")).toBe(1200);
    expect(parseDecimal("12,5")).toBe(12.5);
    expect(parseDecimal(" 12.125 ")).toBe(12.125);
    expect(parseDecimal("")).toBeNull();
    expect(parseDecimal("-1")).toBeNaN();
    expect(parseDecimal("1.2345")).toBeNaN();
    expect(parseDecimal("abc")).toBeNaN();
  });
});

describe("parseAreaForm", () => {
  it("reads a room measured by length and width", () => {
    expect(parseAreaForm(form(room))).toEqual({
      ok: true,
      input: { name: "Living Room", lengthFt: 20, widthFt: 15, sqft: null, wasteBp: 1000 },
    });
  });

  it("names the wrong field", () => {
    expect(parseAreaForm(form({ ...room, name: " " }))).toEqual({ ok: false, error: "areaNameRequired" });
    expect(parseAreaForm(form({ ...room, lengthFt: "abc" }))).toEqual({ ok: false, error: "invalidMeasure" });
    expect(parseAreaForm(form({ ...room, lengthFt: "20000" }))).toEqual({ ok: false, error: "invalidMeasure" });
    expect(parseAreaForm(form({ ...room, wastePercent: "150" }))).toEqual({ ok: false, error: "invalidWaste" });
  });
});

describe("parseLineForm", () => {
  it("reads a free line", () => {
    expect(parseLineForm(form(line))).toEqual({
      ok: true,
      input: {
        description: "Haul away",
        costType: "other",
        unit: "each",
        qtyMode: "manual",
        manualQty: 1,
        unitCostCents: 15000,
        markupBp: 2000,
        taxable: false,
      },
    });
  });

  it("names the wrong field", () => {
    expect(parseLineForm(form({ ...line, description: "" }))).toEqual({ ok: false, error: "descriptionRequired" });
    expect(parseLineForm(form({ ...line, manualQty: "x" }))).toEqual({ ok: false, error: "invalidQty" });
    expect(parseLineForm(form({ ...line, unitCost: "" }))).toEqual({ ok: false, error: "invalidCost" });
    expect(parseLineForm(form({ ...line, markupPercent: "9999" }))).toEqual({ ok: false, error: "invalidMarkup" });
  });
});
