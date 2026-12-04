import "server-only";
import { renderLienWaiverPdf } from "@/lib/pdf/render";
import { todayIn } from "@/lib/proposals/rules";
import { poTotals } from "@/lib/purchasing/rules";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import type { createServerSupabase } from "@/lib/supabase/server";
import { fillGaWaiver } from "./fill";
import { incomingDefaults, incomingForm } from "./incoming";
import { waiverFieldsOf } from "./outgoing";

export type Waiver = Database["public"]["Tables"]["lien_waivers"]["Row"];

export const waiverPdfName = (waiver: Pick<Waiver, "id" | "form">) => `lien-waiver-${waiver.form}-${waiver.id.slice(0, 8)}.pdf`;

async function timeZoneOf(orgId: string) {
  const org = await createAdminSupabase().from("organizations").select("timezone").eq("id", orgId).single();
  if (org.error) throw new Error(`company unavailable: ${org.error.message}`);
  return org.data.timezone;
}

/**
 * The PDF of a signed waiver. It is made and stored once, at the path the database
 * fixed; if that failed right after the signature, the next download makes it
 * from the frozen row. The caller has already checked who is asking.
 */
export async function signedWaiverPdf(waiver: Waiver): Promise<Uint8Array> {
  const admin = createAdminSupabase();
  const documents = admin.storage.from("documents");
  const stored = await documents.download(waiver.signed_pdf_path!);
  if (!stored.error) return new Uint8Array(await stored.data.arrayBuffer());

  const image = await admin.storage.from("signatures").download(waiver.signature_path!);
  if (image.error) throw new Error(`signature unavailable: ${image.error.message}`);
  const signedOn = todayIn(await timeZoneOf(waiver.organization_id), new Date(waiver.signed_at!));
  const bytes = await renderLienWaiverPdf(fillGaWaiver(waiver.form, waiverFieldsOf(waiver, signedOn, waiver.signer_name!)), {
    imagePng: new Uint8Array(await image.data.arrayBuffer()),
  });
  const uploaded = await documents.upload(waiver.signed_pdf_path!, Buffer.from(bytes), { contentType: "application/pdf" });
  if (!uploaded.error) return bytes;
  // An existing file wins: a signed document is never overwritten.
  const winner = await documents.download(waiver.signed_pdf_path!);
  if (winner.error) throw new Error(`signed document not stored: ${uploaded.error.message}`);
  return new Uint8Array(await winner.data.arrayBuffer());
}

/**
 * Asks a sub for the waiver of one payment, as the signed-in user. Nothing is
 * asked of a vendor, and a payment has one open waiver at a time. Throws when the
 * database fails: the payment itself is never undone by this.
 */
export async function requestIncomingWaiver(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  orgId: string,
  billPaymentId: string,
): Promise<"created" | "exists" | "notSub" | "notFound"> {
  const unavailable = (what: string, error: { message: string }) => new Error(`${what} unavailable: ${error.message}`);
  const payment = await supabase.from("bill_payments").select("amount_cents, paid_on, created_at, bill_id")
    .eq("organization_id", orgId).eq("id", billPaymentId).maybeSingle();
  if (payment.error) throw unavailable("payment", payment.error);
  if (!payment.data) return "notFound";
  const bill = await supabase.from("bills").select("job_id, contact_id, purchase_order_id, contacts(*)")
    .eq("organization_id", orgId).eq("id", payment.data.bill_id).single();
  if (bill.error) throw unavailable("bill", bill.error);
  if (bill.data.contacts?.type !== "sub") return "notSub";
  const existing = await supabase.from("lien_waivers").select("id").eq("organization_id", orgId)
    .eq("bill_payment_id", billPaymentId).neq("status", "void").limit(1);
  if (existing.error) throw unavailable("waivers", existing.error);
  if (existing.data.length) return "exists";

  let orderTotal: number | null = null;
  let orderPaid = 0;
  const orderId = bill.data.purchase_order_id;
  if (orderId) {
    const [lines, paid] = await Promise.all([
      supabase.from("purchase_order_lines").select("amount_cents").eq("organization_id", orgId).eq("purchase_order_id", orderId),
      // Up to this payment: asking late for an old one does not make it the final one.
      supabase.from("bill_payments").select("amount_cents, bills!inner(purchase_order_id)")
        .eq("organization_id", orgId).eq("bills.purchase_order_id", orderId).lte("created_at", payment.data.created_at),
    ]);
    if (lines.error) throw unavailable("order", lines.error);
    if (paid.error) throw unavailable("payments", paid.error);
    orderTotal = poTotals(lines.data.map((l) => ({ amountCents: l.amount_cents }))).totalCents;
    orderPaid = paid.data.reduce((sum, p) => sum + p.amount_cents, 0);
  }

  const [job, org] = await Promise.all([
    supabase.from("jobs").select("*, contacts(name)").eq("organization_id", orgId).eq("id", bill.data.job_id).single(),
    supabase.from("organizations").select("name").eq("id", orgId).single(),
  ]);
  if (job.error) throw unavailable("job", job.error);
  if (org.error) throw unavailable("company", org.error);
  const form = incomingForm(orderTotal, orderPaid);
  const { error } = await supabase.from("lien_waivers").insert({
    organization_id: orgId,
    job_id: bill.data.job_id,
    direction: "incoming",
    status: "requested",
    form,
    amount_cents: payment.data.amount_cents,
    through_date: form === "interim" ? payment.data.paid_on : null,
    bill_payment_id: billPaymentId,
    contact_id: bill.data.contact_id,
    ...incomingDefaults(job.data, job.data.contacts?.name ?? "", org.data.name, bill.data.contacts),
  });
  if (error) throw unavailable("waiver", error);
  return "created";
}
