import { describe, expect, it } from "vitest";
import { buildChangeOrderSnapshot, buildProposalSnapshot, canonicalHash, type ProposalInput } from "./snapshot";

// Database rows carry more columns than a client may see.
const leaky = { organizationId: "secret-org", id: "secret-id" };

const line = (description: string, areaId: string | null, sortOrder: number, priceCents: number, taxable: boolean) => ({
  ...leaky,
  areaId,
  description,
  qty: 1,
  unit: "each" as const,
  unitCostCents: 777,
  markupBp: 3333,
  costCents: 777,
  unitPriceCents: priceCents,
  priceCents,
  taxable,
  sortOrder,
});

const input = (): ProposalInput => ({
  org: { ...leaky, name: "Acme", address: "1 Main", phone: "555", license: "L-1", logoPath: null },
  customer: { ...leaky, name: "Client", address: "2 Oak", email: null, phone: null },
  job: { ...leaky, name: "Kitchen", address: "2 Oak" },
  estimate: { id: "e1", number: "EST-1001", version: 1 },
  areas: [
    { id: "a2", name: "Bath", sortOrder: 2 },
    { id: "a1", name: "Living Room", sortOrder: 1 },
    { id: "a3", name: "Empty", sortOrder: 3 },
  ],
  lines: [
    line("Install", "a1", 2, 50000, false),
    line("Material", "a1", 1, 100000, true),
    line("Tile", "a2", 1, 0, false),
    line("Haul away", null, 1, 0, false),
  ],
  number: "PRO-1001",
  language: "en",
  issuedOn: "2026-12-02",
  validDays: 30,
  taxBp: 700,
  depositBp: 5000,
  terms: "Terms",
});

describe("canonicalHash", () => {
  it("is the same for any key order", () => {
    expect(canonicalHash({ a: 1, b: 2 })).toBe(canonicalHash({ b: 2, a: 1 }));
    expect(canonicalHash({ x: [{ a: 1, b: { c: 1, d: 2 } }] })).toBe(canonicalHash({ x: [{ b: { d: 2, c: 1 }, a: 1 }] }));
    expect(canonicalHash({ a: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });

  it("changes with values and array order", () => {
    expect(canonicalHash({ a: 1 })).not.toBe(canonicalHash({ a: 2 }));
    expect(canonicalHash([1, 2])).not.toBe(canonicalHash([2, 1]));
  });
});

describe("buildProposalSnapshot", () => {
  it("never carries cost, markup or internal ids", () => {
    const json = JSON.stringify(buildProposalSnapshot(input()));
    expect(json).not.toMatch(/unitCostCents|markupBp|costCents"|777|3333|secret-|organizationId|areaId/);
  });

  it("orders areas and lines, drops empty areas and totals the document", () => {
    const s = buildProposalSnapshot(input());
    expect(s.areas.map((a) => [a.name, a.lines.map((l) => l.description)])).toEqual([
      ["Living Room", ["Material", "Install"]],
      ["Bath", ["Tile"]],
    ]);
    expect(s.looseLines).toEqual([{ description: "Haul away", qty: 1, unit: "each", unitPriceCents: 0, amountCents: 0 }]);
    expect(s.totals).toEqual({ subtotalCents: 150000, taxCents: 7000, totalCents: 157000 });
    expect(s).toMatchObject({ number: "PRO-1001", issuedOn: "2026-12-02", validUntil: "2027-01-01", depositBp: 5000 });
  });

  it("refuses a line of an unknown area instead of hiding it", () => {
    const bad = input();
    bad.lines.push(line("Ghost", "other-estimate-area", 9, 1, false));
    expect(() => buildProposalSnapshot(bad)).toThrow(/area/);
  });
});

describe("buildChangeOrderSnapshot", () => {
  const changeOrder = (description: string | null) => {
    const { org, customer, job, lines, language, issuedOn, validDays, taxBp, terms } = input();
    const base = { org, customer, job, lines, language, issuedOn, validDays, taxBp, terms };
    return buildChangeOrderSnapshot({ ...base, number: "CO-1001", title: "Add tile", description });
  };

  it("never carries cost, markup or internal ids, and totals with tax", () => {
    const s = changeOrder("Bathroom floor");
    expect(JSON.stringify(s)).not.toMatch(/unitCostCents|markupBp|costCents"|777|3333|secret-|organizationId|areaId|areas|depositBp/);
    expect(s.looseLines.map((l) => l.description)).toEqual(["Material", "Tile", "Haul away", "Install"]);
    expect(s.totals).toEqual({ subtotalCents: 150000, taxCents: 7000, totalCents: 157000 });
    expect(s).toMatchObject({ number: "CO-1001", validUntil: "2027-01-01", description: "Add tile\n\nBathroom floor" });
  });

  it("uses the title alone when there is no description", () => {
    expect(changeOrder("  ").description).toBe("Add tile");
    expect(changeOrder(null).description).toBe("Add tile");
  });
});
