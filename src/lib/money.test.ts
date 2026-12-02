import { describe, expect, it } from "vitest";
import { addMarkup, applyBp, mulQty, parseUSD, toQtyMilli } from "./money";

describe("toQtyMilli", () => {
  it("converts strings and numbers to integer thousandths", () => {
    expect(toQtyMilli("12.345")).toBe(12345);
    expect(toQtyMilli(1.5)).toBe(1500);
    expect(toQtyMilli("1,200")).toBe(1200000);
    expect(toQtyMilli(".5")).toBe(500);
  });

  it("rounds half-up beyond 3 decimals without float drift", () => {
    expect(toQtyMilli(1.0005)).toBe(1001);
    expect(toQtyMilli("2.0004")).toBe(2000);
    expect(toQtyMilli(1e-7)).toBe(0);
  });

  it("throws on invalid input", () => {
    expect(() => toQtyMilli("abc")).toThrow(RangeError);
    expect(() => toQtyMilli("")).toThrow(RangeError);
    expect(() => toQtyMilli("12,5")).toThrow(RangeError);
    expect(() => toQtyMilli(NaN)).toThrow(RangeError);
  });
});

describe("mulQty", () => {
  it("rounds half-up to the cent", () => {
    expect(mulQty(toQtyMilli("12.345"), 199)).toBe(2457);
    expect(mulQty(1500, 333)).toBe(500);
    expect(mulQty(1499, 1)).toBe(1);
  });

  it("rounds negative halves away from zero", () => {
    expect(mulQty(1500, -333)).toBe(-500);
  });

  it("stays exact when the intermediate product exceeds 2^53", () => {
    expect(mulQty(999_999_999, 999_999_999)).toBe(999_999_998_000_000);
  });

  it("throws on non-integer or unsafe results", () => {
    expect(() => mulQty(1.5, 100)).toThrow(RangeError);
    expect(() => mulQty(Number.MAX_SAFE_INTEGER, 100_000)).toThrow(RangeError);
  });
});

describe("applyBp / addMarkup", () => {
  it("applies basis points half-up", () => {
    expect(applyBp(1000, 1250)).toBe(125);
    expect(applyBp(1, 5000)).toBe(1);
    expect(applyBp(1, 4999)).toBe(0);
  });

  it("adds markup on top", () => {
    expect(addMarkup(175, 10000)).toBe(350);
  });
});

describe("parseUSD", () => {
  it("parses US money text into cents", () => {
    expect(parseUSD("$1,234.50")).toBe(123450);
    expect(parseUSD("1,234.5")).toBe(123450);
    expect(parseUSD("$12")).toBe(1200);
    expect(parseUSD(" 0.07 ")).toBe(7);
    expect(parseUSD(".50")).toBe(50);
  });

  it("returns null for invalid input", () => {
    for (const bad of ["abc", "", "$", ".", "12,50", "1,23.00", "1.234", "-5", "1e3"]) {
      expect(parseUSD(bad), bad).toBeNull();
    }
    expect(parseUSD("999999999999999999")).toBeNull();
  });
});
