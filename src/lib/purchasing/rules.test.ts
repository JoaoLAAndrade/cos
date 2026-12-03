import { describe, expect, it } from "vitest";
import { poBalance, poLineAmount, poTotals } from "./rules";

describe("purchase order money", () => {
  it("a line is quantity times unit cost, halves rounding up", () => {
    expect(poLineAmount(2.5, 101)).toBe(253);
    expect(poLineAmount(0.333, 100)).toBe(33);
    expect(poLineAmount(0, 100)).toBe(0);
  });

  it("totals the line amounts", () => {
    expect(poTotals([{ amountCents: 1000 }, { amountCents: 253 }])).toEqual({ totalCents: 1253 });
    expect(poTotals([])).toEqual({ totalCents: 0 });
  });

  it("balance is what is left to bill, negative when overbilled", () => {
    expect(poBalance(1000, 400)).toBe(600);
    expect(poBalance(1000, 1200)).toBe(-200);
  });
});
