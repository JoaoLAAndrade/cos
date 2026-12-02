import { describe, expect, it } from "vitest";
import { areaSqft, estimateTotals, lineQuantity, priceLine } from "./calc";

describe("areaSqft", () => {
  it("multiplies length by width", () => {
    expect(areaSqft({ lengthFt: 12.5, widthFt: 10, sqft: null })).toBe(125);
  });

  it("prefers the informed sq ft over length x width", () => {
    expect(areaSqft({ lengthFt: 12.5, widthFt: 10, sqft: 300 })).toBe(300);
    expect(areaSqft({ lengthFt: 12.5, widthFt: 10, sqft: 0 })).toBe(0);
  });

  it("is 0 when empty or a dimension is missing", () => {
    expect(areaSqft({ lengthFt: null, widthFt: null, sqft: null })).toBe(0);
    expect(areaSqft({ lengthFt: 12, widthFt: null, sqft: null })).toBe(0);
    expect(areaSqft({ lengthFt: null, widthFt: 12, sqft: null })).toBe(0);
  });

  it("rounds half-up to 3 decimals without float drift", () => {
    // 1.5 x 0.333 = 0.4995
    expect(areaSqft({ lengthFt: 1.5, widthFt: 0.333, sqft: null })).toBe(0.5);
    expect(areaSqft({ lengthFt: null, widthFt: null, sqft: 1.0005 })).toBe(1.001);
  });

  it("rejects negative dimensions", () => {
    expect(() => areaSqft({ lengthFt: -10, widthFt: 10, sqft: null })).toThrow(RangeError);
    expect(() => areaSqft({ lengthFt: null, widthFt: null, sqft: -1 })).toThrow(RangeError);
  });
});

describe("lineQuantity", () => {
  const base = {
    qtyMode: "area_with_waste" as const,
    manualQty: null,
    areaSqft: 125,
    wasteBp: 1000,
    coverageSqftPerUnit: null,
  };

  it("adds waste to the area", () => {
    expect(lineQuantity(base)).toBe(137.5);
  });

  it("rounds area with waste half-up to 3 decimals", () => {
    // 0.005 x 1.10 = 0.0055
    expect(lineQuantity({ ...base, areaSqft: 0.005 })).toBe(0.006);
  });

  it("ignores waste in area mode", () => {
    expect(lineQuantity({ ...base, qtyMode: "area" })).toBe(125);
  });

  it("converts sq ft to whole boxes, rounding up", () => {
    expect(lineQuantity({ ...base, coverageSqftPerUnit: 23.64 })).toBe(6);
    expect(lineQuantity({ ...base, areaSqft: 330, wasteBp: 0, coverageSqftPerUnit: 23.64 })).toBe(14);
  });

  it("converts to boxes without waste in area mode", () => {
    // 117 / 23.64 = 4.95; with 10% waste it would be 6
    const i = { ...base, areaSqft: 117, coverageSqftPerUnit: 23.64 };
    expect(lineQuantity({ ...i, qtyMode: "area" })).toBe(5);
    expect(lineQuantity(i)).toBe(6);
  });

  it("does not add a box on an exact multiple", () => {
    // 2.1 / 0.7 is 3.0000000000000004 in floating point
    expect(lineQuantity({ ...base, areaSqft: 2.1, wasteBp: 0, coverageSqftPerUnit: 0.7 })).toBe(3);
    expect(lineQuantity({ ...base, areaSqft: 100, coverageSqftPerUnit: 22 })).toBe(5);
  });

  it("does not lose a box when the excess is below 0.001 sq ft", () => {
    // 21.491 x 1.10 = 23.6401, just over one 23.64 box
    expect(lineQuantity({ ...base, areaSqft: 21.491, coverageSqftPerUnit: 23.64 })).toBe(2);
  });

  it("uses the manual quantity as is, in the line unit", () => {
    const i = { ...base, qtyMode: "manual" as const, manualQty: 3 };
    expect(lineQuantity(i)).toBe(3);
    expect(lineQuantity({ ...i, coverageSqftPerUnit: 23.64 })).toBe(3);
    expect(lineQuantity({ ...i, manualQty: 2.5 })).toBe(2.5);
    expect(lineQuantity({ ...i, manualQty: null })).toBe(0);
  });

  it("is 0 for area 0", () => {
    expect(lineQuantity({ ...base, areaSqft: 0 })).toBe(0);
    expect(lineQuantity({ ...base, areaSqft: 0, coverageSqftPerUnit: 23.64 })).toBe(0);
  });

  it("rejects negative values and non-positive coverage", () => {
    expect(() => lineQuantity({ ...base, areaSqft: -1 })).toThrow(RangeError);
    expect(() => lineQuantity({ ...base, wasteBp: -1 })).toThrow(RangeError);
    expect(() => lineQuantity({ ...base, qtyMode: "manual", manualQty: -1 })).toThrow(RangeError);
    expect(() => lineQuantity({ ...base, coverageSqftPerUnit: 0 })).toThrow(RangeError);
    expect(() => lineQuantity({ ...base, coverageSqftPerUnit: -23.64 })).toThrow(RangeError);
  });
});

describe("priceLine", () => {
  it("rounds cost and price half-up to the cent", () => {
    expect(priceLine({ qty: 137.5, unitCostCents: 175, markupBp: 10000 })).toEqual({
      unitPriceCents: 350,
      costCents: 24063,
      priceCents: 48125,
    });
  });

  it("rounds the unit price before multiplying by quantity", () => {
    // 3 x 1.5 = 4.5 -> unit price 5; 100 x 5 = 500 (not 450)
    expect(priceLine({ qty: 100, unitCostCents: 3, markupBp: 5000 })).toEqual({
      unitPriceCents: 5,
      costCents: 300,
      priceCents: 500,
    });
  });
});

describe("estimateTotals", () => {
  const lines = [
    { costCents: 60000, priceCents: 100000, taxable: true },
    { costCents: 30000, priceCents: 50000, taxable: false },
  ];

  it("taxes only taxable lines", () => {
    expect(estimateTotals(lines, 700)).toEqual({
      costCents: 90000,
      priceCents: 150000,
      taxableCents: 100000,
      taxCents: 7000,
      totalCents: 157000,
      grossProfitCents: 60000,
      marginBp: 4000,
    });
  });

  it("has no tax when taxBp is null", () => {
    expect(estimateTotals(lines, null)).toMatchObject({ taxCents: 0, totalCents: 150000 });
  });

  it("rounds tax once, on the taxable sum", () => {
    // 7% of 7 = 0.49 each (0 if rounded per line); 7% of 21 = 1.47
    const small = { costCents: 0, priceCents: 7, taxable: true };
    expect(estimateTotals([small, small, small], 700).taxCents).toBe(1);
  });

  it("rounds margin half-up in basis points", () => {
    // 1 / 3 = 3333.33 bp; 2 / 3 = 6666.67 bp
    expect(estimateTotals([{ costCents: 2, priceCents: 3, taxable: false }], null).marginBp).toBe(3333);
    expect(estimateTotals([{ costCents: 1, priceCents: 3, taxable: false }], null).marginBp).toBe(6667);
    expect(estimateTotals([{ costCents: 4, priceCents: 3, taxable: false }], null).marginBp).toBe(-3333);
  });

  it("has margin 0 when price is 0", () => {
    expect(estimateTotals([{ costCents: 500, priceCents: 0, taxable: false }], null)).toMatchObject({
      grossProfitCents: -500,
      marginBp: 0,
    });
    expect(estimateTotals([], 700)).toMatchObject({ totalCents: 0, marginBp: 0 });
  });
});
