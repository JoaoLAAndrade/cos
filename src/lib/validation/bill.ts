import { z } from "zod";
import { PAYMENT_METHODS } from "@/lib/invoicing/rules";
import { parseUSD } from "@/lib/money";
import { todayIn } from "@/lib/proposals/rules";
import { COST_TYPES } from "./catalog";

const blankToNull = <T extends z.ZodType>(schema: T) => z.union([z.literal("").transform(() => null), z.null(), schema]);

export const billSchema = z.object({
  contactId: z.uuid(),
  purchaseOrderId: blankToNull(z.uuid()),
  costType: z.enum(COST_TYPES),
  costCodeId: blankToNull(z.uuid()),
  vendorRef: blankToNull(z.string().trim().max(100)),
  billDate: z.iso.date(),
  dueOn: blankToNull(z.iso.date()),
  amountCents: z.int().positive(),
  fileId: blankToNull(z.uuid()),
});

export const billPaymentSchema = z.object({
  amountCents: z.int().positive(),
  method: z.enum(PAYMENT_METHODS),
  paidOn: z.iso.date(),
  reference: z.string().trim().max(100).transform((text) => text || null),
});

export const rejectionSchema = z.string().trim().min(1).max(500);

const ERRORS: Record<string, string> = {
  contactId: "vendorRequired",
  amountCents: "nonPositive",
  billDate: "invalidDate",
  dueOn: "invalidDate",
  paidOn: "invalidDate",
};

function parse<S extends z.ZodType>(
  schema: S,
  form: FormData,
  names: string[],
  errors: Record<string, string> = ERRORS,
): { ok: true; input: z.output<S> } | { ok: false; error: string } {
  const text = (name: string) => String(form.get(name) ?? "");
  const values = Object.fromEntries(names.map((name) => [name, text(name)]));
  const parsed = schema.safeParse({ ...values, amountCents: parseUSD(text("amount")) ?? 0 });
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, error: errors[String(parsed.error.issues[0].path[0])] ?? "invalidInput" };
}

export const parseBillForm = (form: FormData) =>
  parse(billSchema, form, ["contactId", "purchaseOrderId", "costType", "costCodeId", "vendorRef", "billDate", "dueOn", "fileId"]);

// A bill sent through the portal: against an order, or loose on a job. One value
// ("po:<id>" or "job:<id>"), which the server only uses to search the contact's
// own orders.
export const portalBillSchema = z.object({
  against: z
    .templateLiteral([z.enum(["po", "job"]), ":", z.uuid()])
    .transform((value) => ({ kind: value.slice(0, value.indexOf(":")) as "po" | "job", id: value.slice(value.indexOf(":") + 1) })),
  vendorRef: z.string().trim().min(1).max(100),
  billDate: z.iso.date(),
  amountCents: z.int().positive(),
});

export const parsePortalBillForm = (form: FormData) =>
  parse(portalBillSchema, form, ["against", "vendorRef", "billDate"], { ...ERRORS, against: "againstRequired", vendorRef: "numberRequired" });

/** No payment is dated in the future (New York); the database refuses it too. */
export function parseBillPaymentForm(form: FormData) {
  const parsed = parse(billPaymentSchema, form, ["method", "paidOn", "reference"]);
  if (parsed.ok && parsed.input.paidOn > todayIn("America/New_York", new Date())) return { ok: false as const, error: "futureDate" };
  return parsed;
}
