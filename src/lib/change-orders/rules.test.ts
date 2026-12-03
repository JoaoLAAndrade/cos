import { describe, expect, it } from "vitest";
import { buildChangeOrderSnapshot } from "../documents/snapshot";
import { changeOrderInput, changeOrderSchema } from "./rules";

const rows = {
  org: {
    name: "Skyrise", address: "1 Main St", phone: null, license_number: "GA-1", logo_path: null, timezone: "America/New_York",
    document_language: "en", sales_tax_enabled: false, sales_tax_bp: 700, proposal_valid_days: 30, proposal_terms: "Net 7",
  },
  contact: { name: "Ann", email: null, phone: null, address_line1: null, address_line2: null, city: null, state: "GA", zip: null },
  job: { name: "Living room", address_line1: null, address_line2: null, city: null, state: "GA", zip: null },
  order: { title: "Extra closet 40 sq ft", description: null },
  lines: [{ description: "Closet flooring", qty: 40, unit: "sqft" as const, unit_price_cents: 750, cost_cents: 20000, price_cents: 30000, taxable: true, sort_order: 0 }],
};

describe("changeOrderInput", () => {
  it("speaks the document language of the company and dates it in its time zone", () => {
    const input = changeOrderInput(rows, "CO-1001", new Date("2026-12-03T03:30:00Z"));
    expect(input.language).toBe("en");
    expect(input.issuedOn).toBe("2026-12-02");
  });

  it("uses sales tax only when it is on, and never shows cost", () => {
    const off = buildChangeOrderSnapshot(changeOrderInput(rows, "CO-1", new Date()));
    expect(off.totals).toEqual({ subtotalCents: 30000, taxCents: 0, totalCents: 30000 });
    expect(off.description).toBe("Extra closet 40 sq ft");
    expect(JSON.stringify(off)).not.toMatch(/cost|markup|20000/i);
    const on = buildChangeOrderSnapshot(changeOrderInput({ ...rows, org: { ...rows.org, sales_tax_enabled: true } }, "CO-1", new Date()));
    expect(on.totals.taxCents).toBe(2100);
  });
});

describe("changeOrderSchema", () => {
  it("needs a title and turns a blank description into null", () => {
    expect(changeOrderSchema.safeParse({ title: "  ", description: "" }).success).toBe(false);
    expect(changeOrderSchema.parse({ title: " Closet ", description: " " })).toEqual({ title: "Closet", description: null });
  });
});
