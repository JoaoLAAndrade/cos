import { z } from "zod";
import { parseUSD } from "@/lib/money";
import { COST_TYPES, UNITS } from "./catalog";
import { parseDecimal } from "./estimate";

export const PO_KINDS = ["purchase_order", "work_order"] as const;

export const poSchema = z.object({
  contactId: z.uuid(),
  kind: z.enum(PO_KINDS),
  scope: z.string().trim().max(5000).nullable().transform((v) => v || null),
});

// Same limits as an estimate line.
export const poLineSchema = z.object({
  description: z.string().trim().min(1).max(1000),
  costType: z.enum(COST_TYPES),
  unit: z.enum(UNITS),
  qty: z.number().min(0).max(1_000_000),
  unitCostCents: z.int().min(0).max(1_000_000_000),
});

export type PoInput = z.input<typeof poSchema>;
export type PoLineInput = z.input<typeof poLineSchema>;

type Parsed<T> = { ok: true; input: T } | { ok: false; error: string };

function result<T>(parsed: z.ZodSafeParseResult<T>, errors: Record<string, string>): Parsed<T> {
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, error: errors[String(parsed.error.issues[0].path[0])] ?? "invalidInput" };
}

const reader = (form: FormData) => (name: string) => String(form.get(name) ?? "");

export function parsePoForm(form: FormData) {
  const text = reader(form);
  return result(poSchema.safeParse({ contactId: text("contactId"), kind: text("kind"), scope: text("scope") }), {
    contactId: "vendorRequired",
    scope: "scopeTooLong",
  });
}

export function parsePoLineForm(form: FormData) {
  const text = reader(form);
  return result(
    poLineSchema.safeParse({
      description: text("description"),
      costType: text("costType"),
      unit: text("unit"),
      // A blank quantity is a mistake, not zero.
      qty: parseDecimal(text("qty")) ?? NaN,
      unitCostCents: parseUSD(text("unitCost")) ?? NaN,
    }),
    { description: "descriptionRequired", qty: "invalidQty", unitCostCents: "invalidCost" },
  );
}
