// Pure rules of the invoice screens and the public invoice: no database, no browser.
import { z } from "zod";
import type { InvoiceSnapshot } from "../documents/snapshot";
import type { Unit } from "../format";
import { parseLocale } from "../locale";
import { type Cents, parseUSD } from "../money";
import { addressLines, type ProposalRows } from "../proposals/rules";
import { finalAmount, type InvoiceKind } from "./calc";

export const PAYMENT_METHODS = ["check", "zelle", "ach", "cash", "card", "other"] as const;

/** The rest of the original contract. The deposit carried its share of the tax; the final takes what is left. */
export function finalInvoiceAmounts(
  contractTotalCents: Cents,
  contractTaxCents: Cents,
  deposit: { totalCents: Cents; taxCents: Cents },
) {
  const totalCents = finalAmount(contractTotalCents, deposit.totalCents);
  const taxCents = Math.min(Math.max(contractTaxCents - deposit.taxCents, 0), totalCents);
  return { subtotalCents: totalCents - taxCents, taxCents, totalCents };
}

/** Whether the amount fits the balance is decided by validatePayment, which needs the invoice. */
export const paymentSchema = z.object({
  amountCents: z.int(),
  method: z.enum(PAYMENT_METHODS),
  paidOn: z.iso.date(),
  reference: z.string().trim().max(200).transform((text) => text || null),
});

export type PaymentInput = z.input<typeof paymentSchema>;

export function parsePaymentForm(form: FormData): { ok: true; input: z.output<typeof paymentSchema> } | { ok: false; error: string } {
  const text = (name: string) => String(form.get(name) ?? "");
  const amountCents = parseUSD(text("amount"));
  if (amountCents === null) return { ok: false, error: "nonPositive" };
  const parsed = paymentSchema.safeParse({ amountCents, method: text("method"), paidOn: text("paidOn"), reference: text("reference") });
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, error: parsed.error.issues[0].path[0] === "paidOn" ? "invalidDate" : "invalidInput" };
}

export const draftInvoiceSchema = z
  .object({ issueDate: z.iso.date(), dueDate: z.union([z.literal("").transform(() => null), z.null(), z.iso.date()]) })
  .refine((v) => v.dueDate === null || v.dueDate >= v.issueDate);

export type DraftInvoiceInput = z.input<typeof draftInvoiceSchema>;

export type InvoiceRows = {
  org: Pick<ProposalRows["org"], "name" | "address" | "phone" | "license_number" | "logo_path">;
  contact: ProposalRows["contact"];
  job: Omit<ProposalRows["job"], "deposit_bp">;
  invoice: {
    number: string; kind: InvoiceKind; language: string; issue_date: string; due_date: string | null;
    subtotal_cents: number; tax_cents: number; total_cents: number; paid_cents: number;
  };
  lines: { description: string; qty: number; unit: Unit; unit_price_cents: number; amount_cents: number }[];
};

/** What the client sees. The invoice is frozen once it leaves draft; the balance follows the payments. */
export function invoiceSnapshot({ org, contact, job, invoice, lines }: InvoiceRows): InvoiceSnapshot {
  return {
    org: { name: org.name, address: org.address, phone: org.phone, license: org.license_number, logoPath: org.logo_path },
    customer: { name: contact.name, address: addressLines(contact), email: contact.email, phone: contact.phone },
    job: { name: job.name, address: addressLines(job) },
    number: invoice.number,
    kind: invoice.kind,
    language: parseLocale(invoice.language),
    issuedOn: invoice.issue_date,
    // No due date means due on receipt.
    dueOn: invoice.due_date ?? invoice.issue_date,
    lines: lines.map((l) => ({ description: l.description, qty: l.qty, unit: l.unit, unitPriceCents: l.unit_price_cents, amountCents: l.amount_cents })),
    totals: {
      subtotalCents: invoice.subtotal_cents,
      taxCents: invoice.tax_cents,
      totalCents: invoice.total_cents,
      paidCents: invoice.paid_cents,
      balanceCents: invoice.total_cents - invoice.paid_cents,
    },
  };
}
