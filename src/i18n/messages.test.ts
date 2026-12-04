import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import ptBR from "../../messages/pt-BR.json";

const NAMESPACES = [
  "common", "nav", "auth", "settings", "contacts", "jobs", "catalog", "estimates",
  "proposals", "changeOrders", "invoices", "expenses", "costing", "dailyLogs", "documents", "schedule", "time", "waivers", "myWeek", "purchasing", "bills", "reports", "dashboard", "home",
];

function leaves(value: unknown, path = ""): [string, unknown][] {
  if (typeof value !== "object" || value === null) return [[path, value]];
  const entries = Object.entries(value);
  if (entries.length === 0) return [[path, ""]];
  return entries.flatMap(([key, child]) => leaves(child, path ? `${path}.${key}` : key));
}

const keys = (messages: unknown) => leaves(messages).map(([key]) => key).sort();

describe("messages", () => {
  it("have exactly the same keys in both languages", () => {
    expect(keys(ptBR)).toEqual(keys(en));
  });

  it.each([["en", en], ["pt-BR", ptBR]])("%s has no empty or non-text value", (_, messages) => {
    const bad = leaves(messages).filter(([, v]) => typeof v !== "string" || v.trim() === "");
    expect(bad).toEqual([]);
  });

  it.each([["en", en], ["pt-BR", ptBR]])("%s has every namespace", (_, messages) => {
    expect(Object.keys(messages).sort()).toEqual([...NAMESPACES].sort());
  });

  it("keeps unit labels in the documents namespace", () => {
    expect(en.documents.units).toEqual({ sqft: "sq ft", lf: "lf", each: "each", box: "box", hour: "hour" });
    expect(ptBR.documents.units).toEqual({ sqft: "sq ft", lf: "lf", each: "un", box: "cx", hour: "h" });
  });
});
