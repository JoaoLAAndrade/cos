import { describe, expect, it } from "vitest";
import { bpToPercent, orgSettingsSchema, parseOrgSettingsForm, parsePercentToBp } from "./org";

describe("percent text", () => {
  it.each([["7", 700], ["7%", 700], [" 7.25 ", 725], ["7,5", 750], ["0", 0], ["100", 10000]])("%s is %i bp", (text, bp) => {
    expect(parsePercentToBp(text)).toBe(bp);
  });

  it.each(["", "-1", "100.01", "7.255", "abc", "1e2"])("rejects %s", (text) => {
    expect(parsePercentToBp(text)).toBeNull();
  });

  it.each([[700, "7"], [725, "7.25"], [750, "7.5"], [0, "0"], [10000, "100"]])("%i bp shows as %s", (bp, text) => {
    expect(bpToPercent(bp)).toBe(text);
  });
});

function form(overrides: Record<string, string> = {}) {
  const data = new FormData();
  const values = {
    name: " Floor Co ", address: "", phone: "555-0100", licenseNumber: "", timezone: "America/New_York",
    documentLanguage: "en", salesTaxEnabled: "on", salesTaxPercent: "7", depositPercent: "40",
    proposalValidDays: "30", proposalTerms: "", paymentInstructions: " Zelle: pay@example.com ", ...overrides,
  };
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

describe("settings form", () => {
  it("turns the typed values into stored units", () => {
    expect(parseOrgSettingsForm(form())).toEqual({
      ok: true,
      input: {
        name: "Floor Co", address: null, phone: "555-0100", licenseNumber: null, timezone: "America/New_York",
        documentLanguage: "en", salesTaxEnabled: true, salesTaxBp: 700, defaultDepositBp: 4000,
        proposalValidDays: 30, proposalTerms: null, paymentInstructions: "Zelle: pay@example.com",
      },
    });
  });

  it("reads an unchecked sales tax box as off", () => {
    const data = form();
    data.delete("salesTaxEnabled");
    expect(parseOrgSettingsForm(data)).toMatchObject({ ok: true, input: { salesTaxEnabled: false, salesTaxBp: 700 } });
  });

  it.each([
    [{ name: "  " }, "nameRequired"],
    [{ salesTaxPercent: "101" }, "invalidPercent"],
    [{ depositPercent: "" }, "invalidPercent"],
    [{ proposalValidDays: "0" }, "invalidDays"],
    [{ proposalValidDays: "2.5" }, "invalidDays"],
    [{ timezone: "Mars/Base" }, "invalidInput"],
    [{ documentLanguage: "fr" }, "invalidInput"],
  ])("rejects %o with %s", (override, error) => {
    expect(parseOrgSettingsForm(form(override))).toEqual({ ok: false, error });
  });

  it("validates input that did not come from the form", () => {
    expect(orgSettingsSchema.safeParse({ name: "x", salesTaxBp: 20000 }).success).toBe(false);
  });
});
