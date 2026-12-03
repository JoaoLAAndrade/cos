import { describe, expect, it } from "vitest";
import { parsePoForm, parsePoLineForm } from "./purchase-order";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const line = { description: " Install ", costType: "labor", unit: "sqft", qty: "1,200.5", unitCost: "$2.50" };

describe("purchase order forms", () => {
  it("reads an order and drops a blank scope", () => {
    const contactId = "6f1c1d7e-8f0a-4f0e-9a43-2b8f0c4f9a11";
    expect(parsePoForm(form({ contactId, kind: "work_order", scope: "  " }))).toEqual({ ok: true, input: { contactId, kind: "work_order", scope: null } });
    expect(parsePoForm(form({ contactId: "", kind: "work_order" }))).toEqual({ ok: false, error: "vendorRequired" });
  });

  it("reads a line in US numbers and cents", () => {
    expect(parsePoLineForm(form(line))).toEqual({
      ok: true,
      input: { description: "Install", costType: "labor", unit: "sqft", qty: 1200.5, unitCostCents: 250 },
    });
  });

  it.each([
    ["description", " ", "descriptionRequired"],
    ["qty", "", "invalidQty"],
    ["qty", "-1", "invalidQty"],
    ["unitCost", "abc", "invalidCost"],
  ])("refuses %s %j", (name, value, error) => {
    expect(parsePoLineForm(form({ ...line, [name]: value }))).toEqual({ ok: false, error });
  });
});
