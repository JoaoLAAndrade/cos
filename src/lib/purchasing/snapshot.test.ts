import { describe, expect, it } from "vitest";
import { buildPurchaseOrderSnapshot, type PurchaseOrderInput } from "./snapshot";

// extra columns a database row would carry: none of them may reach the vendor
const input = {
  org: { name: "Acme", address: null, phone: null, license: null, logoPath: null, taxBp: 700 },
  vendor: { name: "Ana Tile", address: null, email: "ana@example.com", phone: null, id: "v1", notes: "secret" },
  job: { name: "Kitchen", address: "1 Main St", priceCents: 999 },
  number: "PO-1001",
  kind: "work_order",
  language: "en",
  issuedOn: "2026-12-03",
  scope: "  Set the tile.  ",
  lines: [
    { description: "Second", qty: 1, unit: "each", unitCostCents: 500, amountCents: 500, sortOrder: 2 },
    { description: "First", qty: 2.5, unit: "sqft", unitCostCents: 101, amountCents: 253, sortOrder: 1, priceCents: 900, markupBp: 3000, unitPriceCents: 360, budgetLineId: "b1" },
  ],
} as unknown as PurchaseOrderInput;

const keysOf = (value: unknown): string[] =>
  value !== null && typeof value === "object" ? Object.entries(value).flatMap(([k, v]) => [k, ...keysOf(v)]) : [];

describe("buildPurchaseOrderSnapshot", () => {
  it("po snapshot has no price or markup keys", () => {
    const keys = keysOf(buildPurchaseOrderSnapshot(input));
    expect(keys.filter((k) => /price|markup|tax|notes|^id$|Id$/i.test(k))).toEqual([]);
  });

  it("copies the lines in order, with their cost, and totals them", () => {
    const s = buildPurchaseOrderSnapshot(input);
    expect(s.lines).toEqual([
      { description: "First", qty: 2.5, unit: "sqft", unitCostCents: 101, amountCents: 253 },
      { description: "Second", qty: 1, unit: "each", unitCostCents: 500, amountCents: 500 },
    ]);
    expect(s.totalCents).toBe(753);
    expect(s.scope).toBe("Set the tile.");
    expect(s.vendor).toEqual({ name: "Ana Tile", address: null, email: "ana@example.com", phone: null });
  });

  it("an empty scope is null", () => {
    expect(buildPurchaseOrderSnapshot({ ...input, scope: "  " }).scope).toBeNull();
  });
});
