import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { formatDate, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { todayIn } from "@/lib/proposals/rules";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";
import { getJob } from "../../get-job";
import { GenerateWaiverForm } from "../../waivers/waiver-forms";
import { DatesForm, DeletePaymentForm, SendInvoiceForm, VoidInvoiceForm } from "../invoice-forms";
import { PaymentDialog } from "../payment-dialog";

export default async function InvoicePage({ params }: PageProps<"/jobs/[jobId]/invoices/[invoiceId]">) {
  const { jobId, invoiceId } = await params;
  const job = await getJob(jobId);
  const { orgId, role } = await requireCapability("sales.read");
  if (!isUuid(invoiceId)) notFound();
  const t = await getTranslations("invoices");
  const locale = parseLocale(await getLocale());
  const supabase = await createServerSupabase();

  const found = await supabase.from("invoices").select("*").eq("organization_id", orgId).eq("job_id", job.id).eq("id", invoiceId).maybeSingle();
  if (found.error) throw new Error(`invoice unavailable: ${found.error.message}`);
  if (!found.data) notFound();
  const invoice = found.data;

  const [lines, payments, org] = await Promise.all([
    supabase.from("invoice_lines").select("*").eq("organization_id", orgId).eq("invoice_id", invoice.id).order("sort_order").order("created_at"),
    supabase.from("payments").select("*").eq("organization_id", orgId).eq("invoice_id", invoice.id).order("paid_on").order("created_at"),
    supabase.from("organizations").select("timezone").eq("id", orgId).single(),
  ]);
  if (lines.error) throw new Error(`lines unavailable: ${lines.error.message}`);
  if (payments.error) throw new Error(`payments unavailable: ${payments.error.message}`);
  if (org.error) throw new Error(`company unavailable: ${org.error.message}`);

  const usd = (cents: number) => formatUSD(cents, locale);
  const balance = invoice.total_cents - invoice.paid_cents;
  const open = invoice.status !== "void";
  const writes = can(role, "invoices.write");
  const pays = can(role, "payments.write");
  const waives = can(role, "waivers.outgoing.prepare");
  const totals = [
    ["subtotal", invoice.subtotal_cents],
    ["tax", invoice.tax_cents],
    ["total", invoice.total_cents],
    ["paid", invoice.paid_cents],
    ["balance", balance],
  ] as const;

  return (
    <div className="flex flex-col gap-4">
      <Link href={`/jobs/${job.id}/invoices`} className="w-fit text-sm underline">
        {t("back")}
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{invoice.number}</span>
        <Badge variant="secondary" data-testid="invoice-status">{t(`statuses.${invoice.status}`)}</Badge>
      </div>
      <h2 className="text-lg font-semibold">{t(`kinds.${invoice.kind}`)}</h2>
      <p className="text-sm text-muted-foreground">
        {t("issued", { date: formatDate(invoice.issue_date, locale) })}
        {invoice.due_date && ` · ${t("due", { date: formatDate(invoice.due_date, locale) })}`}
      </p>

      <ul className="divide-y rounded-lg border px-3">
        {lines.data.map((line) => (
          <li key={line.id} className="flex items-start justify-between gap-3 py-3">
            <span className="min-w-0 break-words">{line.description}</span>
            <span className="font-medium tabular-nums">{usd(line.amount_cents)}</span>
          </li>
        ))}
      </ul>

      <dl className="flex flex-col gap-1 tabular-nums">
        {totals.map(([key, cents]) => (
          <div key={key} className={`flex justify-between ${key === "balance" ? "text-xl font-bold" : ""}`}>
            <dt>{t(`totals.${key}`)}</dt>
            <dd data-testid={`invoice-${key}`}>{usd(cents)}</dd>
          </div>
        ))}
      </dl>

      {pays && open && balance > 0 && <PaymentDialog invoiceId={invoice.id} balance={usd(balance)} today={todayIn(org.data.timezone, new Date())} />}

      {payments.data.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-medium">{t("payments")}</h3>
          <ul className="divide-y rounded-lg border px-3">
            {payments.data.map((payment) => (
              <li key={payment.id} aria-label={t(`methods.${payment.method}`)} className="flex flex-col gap-1 py-3">
                <span className="flex justify-between gap-3">
                  <span>{t(`methods.${payment.method}`)} · {formatDate(payment.paid_on, locale)}</span>
                  <span className="font-medium tabular-nums">{usd(payment.amount_cents)}</span>
                </span>
                {payment.reference && <span className="text-sm text-muted-foreground break-words">{payment.reference}</span>}
                {waives && <GenerateWaiverForm paymentId={payment.id} />}
                {pays && <DeletePaymentForm id={payment.id} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      {writes && invoice.status === "draft" && (
        <details>
          <summary className="w-fit cursor-pointer py-1 text-sm underline">{t("editDates")}</summary>
          <div className="pt-2">
            <DatesForm id={invoice.id} issueDate={invoice.issue_date} dueDate={invoice.due_date} />
          </div>
        </details>
      )}

      {open && (writes ? <SendInvoiceForm id={invoice.id} draft={invoice.status === "draft"} linked={invoice.public_token_hash !== null} /> : <p className="text-sm text-muted-foreground">{t("errors.forbidden")}</p>)}
      {open && can(role, "invoices.void") && invoice.kind !== "deposit" && invoice.paid_cents === 0 && <VoidInvoiceForm id={invoice.id} />}
    </div>
  );
}
