import { z } from "zod";
import { LOCALES } from "@/lib/locale";

export const TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
] as const;

/** "7", "7.25%" or "7,5" to basis points; null unless it is between 0 and 100. */
export function parsePercentToBp(text: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{0,2}))?\s*%?$/.exec(text.trim());
  if (!match) return null;
  const bp = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return bp <= 10000 ? bp : null;
}

export const bpToPercent = (bp: number) => String(bp / 100);

const optionalText = (max: number) => z.string().trim().max(max).nullable().transform((v) => v || null);
const bp = z.int().min(0).max(10000);

export const orgSettingsSchema = z.object({
  name: z.string().trim().min(1).max(200),
  address: optionalText(500),
  phone: optionalText(50),
  licenseNumber: optionalText(100),
  timezone: z.enum(TIMEZONES),
  documentLanguage: z.enum(LOCALES),
  salesTaxEnabled: z.boolean(),
  salesTaxBp: bp,
  defaultDepositBp: bp,
  proposalValidDays: z.int().min(1).max(365),
  proposalTerms: optionalText(20000),
  paymentInstructions: optionalText(5000),
});

export type OrgSettingsInput = z.input<typeof orgSettingsSchema>;

const ERROR_BY_FIELD: Record<string, string> = {
  name: "nameRequired",
  salesTaxBp: "invalidPercent",
  defaultDepositBp: "invalidPercent",
  proposalValidDays: "invalidDays",
};

export function parseOrgSettingsForm(
  form: FormData,
): { ok: true; input: z.output<typeof orgSettingsSchema> } | { ok: false; error: string } {
  const text = (name: string) => String(form.get(name) ?? "");
  const parsed = orgSettingsSchema.safeParse({
    name: text("name"),
    address: text("address"),
    phone: text("phone"),
    licenseNumber: text("licenseNumber"),
    timezone: text("timezone"),
    documentLanguage: text("documentLanguage"),
    salesTaxEnabled: form.get("salesTaxEnabled") === "on",
    salesTaxBp: parsePercentToBp(text("salesTaxPercent")),
    defaultDepositBp: parsePercentToBp(text("depositPercent")),
    proposalValidDays: Number(text("proposalValidDays")),
    proposalTerms: text("proposalTerms"),
    paymentInstructions: text("paymentInstructions"),
  });
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, error: ERROR_BY_FIELD[String(parsed.error.issues[0].path[0])] ?? "invalidInput" };
}
