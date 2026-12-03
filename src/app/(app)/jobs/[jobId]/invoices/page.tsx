import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { formatDate, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { createServerSupabase } from "@/lib/supabase/server";
import { getJob } from "../get-job";
import { FinalInvoiceForm } from "./invoice-forms";

export default async function InvoicesPage({ params }: PageProps<"/jobs/[jobId]/invoices">) {
  const job = await getJob((await params).jobId);
  const { orgId, role } = await requireCapability("sales.read");
  const t = await getTranslations("invoices");
  const locale = parseLocale(await getLocale());
  const supabase = await createServerSupabase();

  const [invoices, budget] = await Promise.all([
    supabase.from("invoices").select("*").eq("organization_id", orgId).eq("job_id", job.id).order("created_at"),
    supabase.from("budgets").select("id").eq("organization_id", orgId).eq("job_id", job.id).limit(1),
  ]);
  if (invoices.error) throw new Error(`invoices unavailable: ${invoices.error.message}`);
  if (budget.error) throw new Error(`budget unavailable: ${budget.error.message}`);
  const sold = budget.data.length > 0;

  return (
    <div className="flex flex-col gap-4">
      {sold && can(role, "invoices.write") && <FinalInvoiceForm jobId={job.id} />}
      {!sold && <p className="text-muted-foreground">{t("needSale")}</p>}
      {sold && invoices.data.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
      <ul className="flex flex-col gap-3">
        {invoices.data.map((invoice) => (
          <li key={invoice.id} aria-label={invoice.number}>
            <Link href={`/jobs/${job.id}/invoices/${invoice.id}`} className="flex flex-col gap-1 rounded-lg border p-3 hover:bg-muted">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{invoice.number}</span>
                <Badge variant="secondary">{t(`statuses.${invoice.status}`)}</Badge>
                <span className="font-medium tabular-nums">{formatUSD(invoice.total_cents, locale)}</span>
              </span>
              <span>{t(`kinds.${invoice.kind}`)}</span>
              <span className="text-sm text-muted-foreground">
                {formatDate(invoice.issue_date, locale)}
                {invoice.status !== "void" && ` · ${t("balanceOf", { amount: formatUSD(invoice.total_cents - invoice.paid_cents, locale) })}`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
