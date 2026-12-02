import { describe, expect, it } from "vitest";
import { parseLocale } from "./locale";

describe("parseLocale", () => {
  it("keeps supported languages", () => {
    expect(parseLocale("pt-BR")).toBe("pt-BR");
    expect(parseLocale("en")).toBe("en");
  });

  it("falls back to English", () => {
    expect(parseLocale(undefined)).toBe("en");
    expect(parseLocale("fr")).toBe("en");
  });
});
