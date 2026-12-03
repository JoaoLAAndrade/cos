import "server-only";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { isToken } from "@/lib/proposals/rules";
import { hashToken } from "@/lib/tokens";
import { invoiceSnapshot } from "./rules";

export type Invoice = Database["public"]["Tables"]["invoices"]["Row"];

export const pdfName = (invoice: Pick<Invoice, "number">) => `Invoice-${invoice.number}.pdf`;

/**
 * The invoice of a public link, or null. The token is the only credential of the
 * visitor. A voided or expired invoice has no page.
 */
export async function findByToken(token: string): Promise<Invoice | null> {
  if (!isToken(token)) return null;
  const { data, error } = await createAdminSupabase()
    .from("invoices")
    .select("*")
    .eq("public_token_hash", hashToken(token))
    .maybeSingle();
  if (error) throw new Error(`invoice unavailable: ${error.message}`);
  if (!data || data.status === "void" || data.status === "draft") return null;
  if (data.token_expires_at && Date.parse(data.token_expires_at) <= Date.now()) return null;
  return data;
}

/** Everything the public page and the PDF show. The caller has already checked who is asking. */
export async function publicInvoice(invoice: Invoice) {
  const admin = createAdminSupabase();
  const org = invoice.organization_id;
  const [company, job, lines] = await Promise.all([
    admin.from("organizations").select("*").eq("id", org).single(),
    admin.from("jobs").select("*, contacts(*)").eq("organization_id", org).eq("id", invoice.job_id).single(),
    admin.from("invoice_lines").select("*").eq("organization_id", org).eq("invoice_id", invoice.id).order("sort_order").order("created_at"),
  ]);
  if (company.error || job.error || lines.error || !job.data.contacts) throw new Error("invoice details unavailable");
  return {
    snapshot: invoiceSnapshot({ org: company.data, contact: job.data.contacts, job: job.data, invoice, lines: lines.data }),
    paymentInstructions: company.data.payment_instructions,
  };
}
