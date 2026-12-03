import { z } from "zod";
import { parseUSD } from "@/lib/money";

export const COST_TYPES = ["material", "labor", "subcontractor", "equipment", "other"] as const;
export const UNITS = ["sqft", "lf", "each", "box", "hour"] as const;
export const ITEM_FILTERS = ["active", "inactive", "all"] as const;

// $10,000,000.00 per unit and 1000% markup: anything above is a typing mistake.
const MAX_UNIT_COST_CENTS = 1_000_000_000;
const MAX_MARKUP_BP = 100_000;

export const catalogItemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable().transform((v) => v || null),
  costType: z.enum(COST_TYPES),
  unit: z.enum(UNITS),
  unitCostCents: z.int().min(0).max(MAX_UNIT_COST_CENTS),
  markupBp: z.int().min(0).max(MAX_MARKUP_BP),
  costCodeId: z.guid().nullable(),
  taxable: z.boolean(),
  coverageSqftPerUnit: z.number().positive().nullable(),
});

export type CatalogItemInput = z.input<typeof catalogItemSchema>;

const ERROR_BY_FIELD: Record<string, string> = {
  name: "nameRequired",
  unitCostCents: "invalidCost",
  markupBp: "invalidMarkup",
  coverageSqftPerUnit: "invalidCoverage",
};

/** "30", "150%" or "12,5" to basis points; NaN if it is not a percentage. */
export function markupToBp(text: string): number {
  const match = /^(\d{1,4})(?:[.,](\d{0,2}))?\s*%?$/.exec(text.trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : NaN;
}

/** Blank means "no coverage"; the database keeps at most 3 decimals. */
function coverageValue(text: string): number | null {
  const value = text.trim();
  if (!value) return null;
  return /^\d{1,7}(\.\d{0,3})?$/.test(value) ? Number(value) : NaN;
}

export function parseCatalogForm(
  form: FormData,
): { ok: true; input: z.output<typeof catalogItemSchema> } | { ok: false; error: string } {
  const text = (name: string) => String(form.get(name) ?? "");
  const parsed = catalogItemSchema.safeParse({
    name: text("name"),
    description: text("description"),
    costType: text("costType"),
    unit: text("unit"),
    unitCostCents: parseUSD(text("unitCost")) ?? NaN,
    markupBp: markupToBp(text("markupPercent")),
    costCodeId: text("costCodeId") || null,
    taxable: form.has("taxable"),
    coverageSqftPerUnit: coverageValue(text("coverage")),
  });
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, error: ERROR_BY_FIELD[String(parsed.error.issues[0].path[0])] ?? "invalidInput" };
}
