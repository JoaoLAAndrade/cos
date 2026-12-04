import { describe, expect, it } from "vitest";
import { fillGaWaiver } from "./fill";
import { isPaidInFull, missingFields, outgoingDefaults, waiverFieldsOf } from "./outgoing";

const job = {
  name: "Lee floors",
  address_line1: "12 Oak St",
  address_line2: null,
  city: "Marietta",
  state: "GA",
  zip: "30060",
  property_city: null,
  property_county: "Cobb",
  property_owner_name: null,
  hired_by_name: null,
  property_legal_description: null,
};
const org = { name: "Skyrise Construction", address: "1 Main St, Atlanta, GA" };

describe("outgoingDefaults", () => {
  it("uses the client as contractor and owner when the job names nobody else", () => {
    expect(outgoingDefaults(job, "Ann Customer", org)).toMatchObject({
      contractor_name: "Ann Customer",
      owner_name: "Ann Customer",
      project_title: "Lee floors",
      city: "Marietta",
      property_county: "Cobb",
      county: "Cobb",
      property_description: "12 Oak St, Marietta, GA 30060",
      signer_company: "Skyrise Construction",
      signer_address: "1 Main St, Atlanta, GA",
    });
  });

  it("prefers what the job says about the property", () => {
    const full = { ...job, hired_by_name: "Peach Builders", property_owner_name: "Bo Owner", property_city: "Smyrna", property_legal_description: "Lot 4" };
    expect(outgoingDefaults(full, "Ann Customer", org)).toMatchObject({
      contractor_name: "Peach Builders", owner_name: "Bo Owner", city: "Smyrna", property_description: "Lot 4",
    });
  });
});

describe("isPaidInFull", () => {
  it("needs a contract and every cent of it", () => {
    expect(isPaidInFull(160500, 160500)).toBe(true);
    expect(isPaidInFull(160500, 160499)).toBe(false);
    expect(isPaidInFull(null, 160500)).toBe(false);
    expect(isPaidInFull(0, 0)).toBe(false);
  });
});

describe("signing a draft", () => {
  const row = { ...outgoingDefaults(job, "Ann Customer", org), form: "interim" as const, amount_cents: 80250, through_date: "2026-12-03" };

  it("a form with a blank cannot be signed", () => {
    expect(missingFields(row)).toEqual([]);
    expect(missingFields({ ...row, county: " ", signer_address: null })).toEqual(["county", "signer_address"]);
  });

  it("prints the row, the day and who signed", () => {
    const text = fillGaWaiver(row.form, waiverFieldsOf(row, "2026-12-03", "Maria Oliveira")).paragraphs.join("\n");
    for (const expected of ["Ann Customer", "$802.50", "Maria Oliveira, Skyrise Construction", "3 DAY OF December, 2026"]) expect(text).toContain(expected);
  });
});
