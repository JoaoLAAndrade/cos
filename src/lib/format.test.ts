import { describe, expect, it } from "vitest";
import { formatDate, formatQty, formatUSD } from "./format";

describe("formatUSD", () => {
  it("uses the US pattern in both languages", () => {
    expect(formatUSD(123450, "pt-BR")).toBe("$1,234.50");
    expect(formatUSD(123450, "en")).toBe("$1,234.50");
    expect(formatUSD(-5, "en")).toBe("-$0.05");
  });
});

describe("formatDate", () => {
  it("shows the New York day as MM/DD/YYYY", () => {
    expect(formatDate("2026-12-03T03:30:00Z", "en")).toBe("12/02/2026");
    expect(formatDate(new Date("2026-07-04T03:59:00Z"), "pt-BR")).toBe("07/03/2026");
  });

  it("keeps date-only values (database date columns) on the same day", () => {
    expect(formatDate("2026-12-02", "en")).toBe("12/02/2026");
  });

  it("throws on invalid dates", () => {
    expect(() => formatDate("nope", "en")).toThrow(RangeError);
  });
});

describe("formatQty", () => {
  it("formats quantity with unit label", () => {
    expect(formatQty(10, "sqft", "en")).toBe("10 sq ft");
    expect(formatQty(1237.5, "sqft", "pt-BR")).toBe("1,237.5 sq ft");
    expect(formatQty(12.345, "lf", "en")).toBe("12.345 lf");
  });

  it("translates count and time units", () => {
    expect(formatQty(6, "box", "en")).toBe("6 box");
    expect(formatQty(6, "box", "pt-BR")).toBe("6 cx");
    expect(formatQty(3, "each", "pt-BR")).toBe("3 un");
    expect(formatQty(8, "hour", "pt-BR")).toBe("8 h");
  });
});
