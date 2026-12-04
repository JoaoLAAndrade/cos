import { describe, expect, it } from "vitest";
import { incomingDefaults, incomingForm, officeBlanks } from "./incoming";

const job = {
  name: "Lee floors",
  address_line1: "22 Site Ave",
  address_line2: null,
  city: "Marietta",
  state: "GA",
  zip: "30060",
  property_city: null,
  property_county: "Cobb",
  property_owner_name: null,
  hired_by_name: "Peach Builders LLC",
  property_legal_description: null,
};
const sub = { name: "Tina Tile", company_name: "Tile Pros LLC", address_line1: "9 Grout Rd", address_line2: null, city: "Marietta", state: "GA", zip: "30060" };

describe("incomingForm", () => {
  it("is interim until the order is paid in full", () => {
    expect(incomingForm(100_000, 99_999)).toBe("interim");
    expect(incomingForm(100_000, 100_000)).toBe("final");
    expect(incomingForm(100_000, 120_000)).toBe("final");
  });

  it("is interim without an order, or with an empty one", () => {
    expect(incomingForm(null, 100_000)).toBe("interim");
    expect(incomingForm(0, 100_000)).toBe("interim");
  });
});

describe("incomingDefaults", () => {
  it("names our company as the contractor and the sub as the signer", () => {
    expect(incomingDefaults(job, "Ann Customer", "Skyrise Construction", sub)).toMatchObject({
      contractor_name: "Skyrise Construction",
      owner_name: "Ann Customer",
      project_title: "Lee floors",
      property_county: "Cobb",
      county: "Cobb",
      signer_company: "Tile Pros LLC",
      signer_address: "9 Grout Rd, Marietta, GA 30060",
    });
  });

  it("uses the sub's name when there is no company name", () => {
    expect(incomingDefaults(job, "Ann", "Skyrise", { ...sub, company_name: null }).signer_company).toBe("Tina Tile");
  });
});

describe("officeBlanks", () => {
  const row = incomingDefaults(job, "Ann", "Skyrise", sub);

  it("leaves the signer's address to the sub", () => {
    expect(officeBlanks({ ...row, signer_address: "" })).toEqual([]);
  });

  it("lists what the office still has to fill in", () => {
    expect(officeBlanks({ ...row, county: " ", property_county: "" })).toEqual(["property_county", "county"]);
  });
});
