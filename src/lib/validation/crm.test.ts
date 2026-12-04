import { describe, expect, it } from "vitest";
import { isUuid, likePattern, parseContactForm, parseJobForm, parseWaiverDetailsForm } from "./crm";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const id = "3f2b8c1e-9a4d-4f6b-8c2a-1d5e7f9a0b3c";

describe("contact form", () => {
  it("trims text and turns empty optional fields into null", () => {
    const parsed = parseContactForm(form({ type: "customer", name: "  Ann Lee ", email: "", city: " Atlanta " }));
    expect(parsed).toMatchObject({ ok: true, input: { name: "Ann Lee", email: null, city: "Atlanta" } });
  });

  it.each([
    [{ type: "customer", name: "  " }, "nameRequired"],
    [{ type: "friend", name: "Ann" }, "invalidInput"],
    [{ type: "lead", name: "Ann", email: "ann@" }, "invalidEmail"],
  ])("rejects %o with %s", (values, error) => {
    expect(parseContactForm(form(values))).toEqual({ ok: false, error });
  });
});

describe("job form", () => {
  const base = { customerId: id, name: "Kitchen floor", depositPercent: "40" };

  it("reads the deposit as basis points and empty dates as null", () => {
    const parsed = parseJobForm(form({ ...base, startDate: "", endDate: "2026-12-20" }));
    expect(parsed).toMatchObject({ ok: true, input: { depositBp: 4000, startDate: null, endDate: "2026-12-20" } });
  });

  it.each([
    [{ customerId: "" }, "customerRequired"],
    [{ name: "" }, "nameRequired"],
    [{ depositPercent: "120" }, "invalidPercent"],
    [{ startDate: "2026-02-30" }, "invalidDate"],
    [{ startDate: "2026-12-10", endDate: "2026-12-09" }, "endBeforeStart"],
  ])("rejects %o with %s", (values, error) => {
    expect(parseJobForm(form({ ...base, ...values }))).toEqual({ ok: false, error });
  });
});

describe("job lien waiver details", () => {
  const base = { customerId: id, name: "Kitchen floor", depositPercent: "40" };

  it("are optional and blank ones become null", () => {
    expect(parseJobForm(form(base))).toMatchObject({ ok: true, input: { propertyCity: null, hiredByName: null, propertyLegalDescription: null } });
    const typed = form({ propertyCity: " Marietta ", propertyCounty: "Cobb", propertyOwnerName: "Jane", hiredByName: "", propertyLegalDescription: "Land lot 1" });
    expect(parseWaiverDetailsForm(typed)).toEqual({
      ok: true,
      input: { propertyCity: "Marietta", propertyCounty: "Cobb", propertyOwnerName: "Jane", hiredByName: null, propertyLegalDescription: "Land lot 1" },
    });
  });

  it("have a size limit", () => {
    expect(parseWaiverDetailsForm(form({ propertyLegalDescription: "x".repeat(2001) }))).toEqual({ ok: false, error: "invalidInput" });
  });
});

describe("helpers", () => {
  it("recognizes ids", () => {
    expect(isUuid(id)).toBe(true);
    expect(isUuid("new")).toBe(false);
  });

  it("searches typed wildcards literally", () => {
    expect(likePattern("50%_a\\")).toBe("%50\\%\\_a\\\\%");
  });
});
