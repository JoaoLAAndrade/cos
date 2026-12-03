import { z } from "zod";
import { parseUSD } from "@/lib/money";
import { parsePercentToBp } from "@/lib/settings/org";
import { COST_TYPES, markupToBp, UNITS } from "./catalog";

export const QTY_MODES = ["area_with_waste", "area", "manual"] as const;

// Limits that keep quantities inside numeric(12,3) and catch typing mistakes.
const MAX_FEET = 10_000;
const MAX_SQFT = 10_000_000;
const MAX_QTY = 1_000_000;
const MAX_UNIT_COST_CENTS = 1_000_000_000;
const MAX_MARKUP_BP = 100_000;

/** "1,200" (US grouping), "12.5" or "12,5"; null when blank, NaN when invalid. */
export function parseDecimal(text: string): number | null {
  let value = text.trim();
  if (!value) return null;
  if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(value)) value = value.replaceAll(",", "");
  else value = value.replace(",", ".");
  return /^(\d+(\.\d{0,3})?|\.\d{1,3})$/.test(value) ? Number(value) : NaN;
}

const measure = (max: number) => z.number().min(0).max(max).nullable();

export const areaSchema = z.object({
  name: z.string().trim().min(1).max(200),
  lengthFt: measure(MAX_FEET),
  widthFt: measure(MAX_FEET),
  sqft: measure(MAX_SQFT),
  wasteBp: z.int().min(0).max(10000),
});

export const lineSchema = z.object({
  description: z.string().trim().min(1).max(500),
  costType: z.enum(COST_TYPES),
  unit: z.enum(UNITS),
  qtyMode: z.enum(QTY_MODES),
  manualQty: measure(MAX_QTY),
  unitCostCents: z.int().min(0).max(MAX_UNIT_COST_CENTS),
  markupBp: z.int().min(0).max(MAX_MARKUP_BP),
  taxable: z.boolean(),
});

export type AreaInput = z.output<typeof areaSchema>;
export type LineInput = z.output<typeof lineSchema>;

type Parsed<T> = { ok: true; input: T } | { ok: false; error: string };

function result<T>(parsed: z.ZodSafeParseResult<T>, errors: Record<string, string>): Parsed<T> {
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, error: errors[String(parsed.error.issues[0].path[0])] ?? "invalidInput" };
}

const reader = (form: FormData) => (name: string) => String(form.get(name) ?? "");

export function parseAreaForm(form: FormData): Parsed<AreaInput> {
  const text = reader(form);
  return result(
    areaSchema.safeParse({
      name: text("name"),
      lengthFt: parseDecimal(text("lengthFt")),
      widthFt: parseDecimal(text("widthFt")),
      sqft: parseDecimal(text("sqft")),
      wasteBp: text("wastePercent").trim() ? (parsePercentToBp(text("wastePercent")) ?? NaN) : 0,
    }),
    { name: "areaNameRequired", lengthFt: "invalidMeasure", widthFt: "invalidMeasure", sqft: "invalidMeasure", wasteBp: "invalidWaste" },
  );
}

export function parseLineForm(form: FormData): Parsed<LineInput> {
  const text = reader(form);
  return result(
    lineSchema.safeParse({
      description: text("description"),
      costType: text("costType"),
      unit: text("unit"),
      qtyMode: text("qtyMode"),
      manualQty: parseDecimal(text("manualQty")),
      unitCostCents: parseUSD(text("unitCost")) ?? NaN,
      markupBp: markupToBp(text("markupPercent")),
      taxable: form.has("taxable"),
    }),
    { description: "descriptionRequired", manualQty: "invalidQty", unitCostCents: "invalidCost", markupBp: "invalidMarkup" },
  );
}
