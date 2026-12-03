import { describe, expect, it } from "vitest";
import { groupByCostCode } from "./group";

const codes = [
  { id: "b", code: "09-600", name: "Flooring" },
  { id: "a", code: "06-200", name: "Trim" },
];
const line = (cost_code_id: string | null, cost_cents: number, price_cents: number) => ({ cost_code_id, cost_cents, price_cents });

describe("groupByCostCode", () => {
  it("groups lines by cost code, ordered by code, with the uncoded ones last", () => {
    const groups = groupByCostCode([line(null, 1, 2), line("b", 100, 200), line("a", 10, 20), line("b", 5, 6)], codes);
    expect(groups.map((g) => [g.code?.code ?? null, g.lines.length, g.costCents, g.priceCents])).toEqual([
      ["06-200", 1, 10, 20],
      ["09-600", 2, 105, 206],
      [null, 1, 1, 2],
    ]);
  });

  it("returns nothing for an empty budget", () => {
    expect(groupByCostCode([], codes)).toEqual([]);
  });
});
