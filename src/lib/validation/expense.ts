import { z } from "zod";
import { parseUSD } from "../money";
import { COST_TYPES } from "./catalog";

const optionalId = z.union([z.literal("").transform(() => null), z.null(), z.uuid()]);

export const expenseSchema = z.object({
  spentOn: z.iso.date(),
  vendorId: optionalId,
  costType: z.enum(COST_TYPES),
  costCodeId: optionalId,
  description: z.string().trim().min(1).max(500),
  amountCents: z.int().positive(),
});

export type ExpenseInput = z.input<typeof expenseSchema>;

const ERROR_BY_FIELD: Record<string, string> = {
  spentOn: "invalidDate",
  description: "descriptionRequired",
  amountCents: "nonPositive",
};

export function parseExpenseForm(form: FormData): { ok: true; input: z.output<typeof expenseSchema> } | { ok: false; error: string } {
  const text = (name: string) => String(form.get(name) ?? "");
  const amountCents = parseUSD(text("amount"));
  const parsed = expenseSchema.safeParse({
    spentOn: text("spentOn"),
    vendorId: text("vendorId"),
    costType: text("costType"),
    costCodeId: text("costCodeId"),
    description: text("description"),
    amountCents: amountCents ?? 0,
  });
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, error: ERROR_BY_FIELD[String(parsed.error.issues[0].path[0])] ?? "invalidInput" };
}
