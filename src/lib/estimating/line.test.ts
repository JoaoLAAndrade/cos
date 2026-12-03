import { describe, expect, it } from "vitest";
import { computeLine, costGroups, defaultQtyMode } from "./line";

const living = { lengthFt: 20, widthFt: 15, sqft: null, wasteBp: 1000 };
const lvp = {
  unit: "box" as const,
  qtyMode: "area_with_waste" as const,
  manualQty: null,
  unitCostCents: 5900,
  markupBp: 3000,
};

describe("computeLine", () => {
  it("turns a room with waste into whole boxes", () => {
    expect(computeLine(lvp, living, 23.64)).toEqual({
      qtyMode: "area_with_waste",
      manualQty: null,
      qty: 14,
      unitPriceCents: 7670,
      costCents: 82600,
      priceCents: 107380,
    });
  });

  it("uses the area with waste for a sq ft line and ignores a coverage there", () => {
    expect(computeLine({ ...lvp, unit: "sqft" }, living, 23.64).qty).toBe(330);
  });

  it("ignores waste in area mode", () => {
    expect(computeLine({ ...lvp, unit: "sqft", qtyMode: "area" }, living, null).qty).toBe(300);
  });

  it("falls back to the typed quantity without a room", () => {
    const result = computeLine({ ...lvp, unit: "sqft", manualQty: 5 }, null, null);
    expect(result).toMatchObject({ qtyMode: "manual", manualQty: 5, qty: 5 });
  });

  it("does not treat sq ft as linear feet or as boxes of unknown coverage", () => {
    expect(computeLine({ ...lvp, unit: "lf", manualQty: 80 }, living, null)).toMatchObject({ qtyMode: "manual", qty: 80 });
    expect(computeLine(lvp, living, null)).toMatchObject({ qtyMode: "manual", qty: 0 });
  });

  it("drops the typed quantity when the room drives the line", () => {
    expect(computeLine({ ...lvp, manualQty: 3 }, living, 23.64).manualQty).toBeNull();
  });
});

describe("defaultQtyMode", () => {
  it("follows the room only when the unit can be derived from sq ft", () => {
    expect(defaultQtyMode("sqft", true, null)).toBe("area_with_waste");
    expect(defaultQtyMode("box", true, 23.64)).toBe("area_with_waste");
    expect(defaultQtyMode("box", true, null)).toBe("manual");
    expect(defaultQtyMode("lf", true, null)).toBe("manual");
    expect(defaultQtyMode("sqft", false, null)).toBe("manual");
  });
});

describe("costGroups", () => {
  it("separates material, labor and everything else", () => {
    const line = (cost_type: "material" | "labor" | "equipment", cost: number) => ({
      cost_type,
      cost_cents: cost,
      price_cents: cost * 2,
    });
    expect(costGroups([line("material", 10), line("labor", 20), line("equipment", 5), line("material", 1)])).toEqual({
      material: { costCents: 11, priceCents: 22 },
      labor: { costCents: 20, priceCents: 40 },
      other: { costCents: 5, priceCents: 10 },
    });
  });
});
