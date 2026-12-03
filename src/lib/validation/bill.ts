import { z } from "zod";
import { PAYMENT_METHODS } from "@/lib/invoicing/rules";
import { parseUSD } from "@/lib/money";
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

function parse<S extends z.ZodType>(schema: S, form: FormData, names: string[]): { ok: true; input: z.output<S> } | { ok: false; error: string } {
  const text = (name: string) => String(form.get(name) ?? "");
  const values = Object.fromEntries(names.map((name) => [name, text(name)]));
  const parsed = schema.safeParse({ ...values, amountCents: parseUSD(text("amount")) ?? 0 });
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, error: ERRORS[String(parsed.error.issues[0].path[0])] ?? "invalidInput" };
}

export const parseBillForm = (form: FormData) =>
  parse(billSchema, form, ["contactId", "purchaseOrderId", "costType", "costCodeId", "vendorRef", "billDate", "dueOn", "fileId"]);

export const parseBillPaymentForm = (form: FormData) => parse(billPaymentSchema, form, ["method", "paidOn", "reference"]);
