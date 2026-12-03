import { getLocale, getTranslations } from "next-intl/server";
import { getActiveOrgId } from "@/lib/auth/active-org";
import { invoiceSums, jobCostingReport } from "@/lib/costing/report";
import { formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { bpToPercent } from "@/lib/settings/org";
import { createServerSupabase } from "@/lib/supabase/server";
import { getJob } from "../get-job";

export default async function CostingPage({ params }: PageProps<"/jobs/[jobId]/costing">) {
  const job = await getJob((await params).jobId);
  const orgId = await getActiveOrgId();
  const t = await getTranslations("costing");
  const types = await getTranslations("catalog.costTypes");
  const locale = parseLocale(await getLocale());
  const usd = (cents: number) => formatUSD(cents, locale);
  const supabase = await createServerSupabase();

  const [budget, totals, expenses, invoices, codes] = await Promise.all([
    supabase.from("budgets").select("id").eq("organization_id", orgId).eq("job_id", job.id).maybeSingle(),
    supabase.from("job_contract_totals").select("*").eq("organization_id", orgId).eq("job_id", job.id).maybeSingle(),
    supabase.from("job_expenses").select("cost_code_id, cost_type, amount_cents").eq("organization_id", orgId).eq("job_id", job.id),
    supabase.from("invoices").select("status, total_cents, paid_cents").eq("organization_id", orgId).eq("job_id", job.id),
    supabase.from("cost_codes").select("id, code, name").eq("organization_id", orgId),
  ]);
  if (budget.error) throw new Error(`budget unavailable: ${budget.error.message}`);
  if (totals.error) throw new Error(`contract totals unavailable: ${totals.error.message}`);
  if (expenses.error) throw new Error(`expenses unavailable: ${expenses.error.message}`);
  if (invoices.error) throw new Error(`invoices unavailable: ${invoices.error.message}`);
  if (codes.error) throw new Error(`cost codes unavailable: ${codes.error.message}`);
  const lines = budget.data
    ? await supabase.from("budget_lines").select("cost_code_id, cost_type, cost_cents, price_cents")
        .eq("organization_id", orgId).eq("budget_id", budget.data.id).order("created_at").order("id")
    : { data: [], error: null };
  if (lines.error) throw new Error(`budget lines unavailable: ${lines.error.message}`);

  const report = jobCostingReport({
    budgetLines: lines.data.map((l) => ({ costCodeId: l.cost_code_id, costType: l.cost_type, costCents: l.cost_cents, priceCents: l.price_cents })),
    expenses: expenses.data.map((e) => ({ costCodeId: e.cost_code_id, costType: e.cost_type, amountCents: e.amount_cents })),
    originalContractCents: totals.data?.original_cents ?? 0,
    changeOrdersCents: totals.data?.change_orders_cents ?? 0,
    ...invoiceSums(invoices.data),
  });

  const main = [
    ["sold", report.revisedContractCents],
    ["planned", report.budgetCostCents],
    ["spent", report.actualCostCents],
    ["received", report.collectedCents],
  ] as const;
  const details = [
    ["invoiced", usd(report.invoicedCents)],
    ["receivable", usd(report.receivableCents)],
    ["projected", usd(report.projectedProfitCents)],
    ["margin", `${bpToPercent(report.projectedMarginBp)}%`],
  ] as const;
  const rows = report.rows
    .map((row) => {
      const code = codes.data.find(({ id }) => id === row.costCodeId);
      return { ...row, code, name: code ? `${code.code} ${code.name}` : types(row.costType) };
    })
    // Cost codes in code order, then the lines without one.
    .sort((a, b) => Number(!a.code) - Number(!b.code) || (a.code?.code ?? "").localeCompare(b.code?.code ?? ""));

  return (
    <div className="flex flex-col gap-4 tabular-nums">
      {!budget.data && <p className="text-muted-foreground">{t("notSold")}</p>}
      <dl className="grid grid-cols-2 gap-2">
        {main.map(([key, cents]) => (
          <div key={key} className="min-w-0 rounded-lg border p-3">
            <dt className="text-sm text-muted-foreground">{t(key)}</dt>
            <dd data-testid={`costing-${key}`} className="text-lg font-semibold break-words">{usd(cents)}</dd>
          </div>
        ))}
        <div className="col-span-2 rounded-lg border-2 border-primary p-3">
          <dt className="font-medium">{t("profit")}</dt>
          <dd data-testid="costing-profit" className={`text-3xl font-semibold ${report.currentProfitCents < 0 ? "text-destructive" : ""}`}>
            {usd(report.currentProfitCents)}
          </dd>
          <dd className="text-sm text-muted-foreground">{t("profitHint")}</dd>
        </div>
      </dl>
      <dl className="flex flex-col gap-1 rounded-lg border p-3">
        {details.map(([key, value]) => (
          <div key={key} className="flex justify-between gap-3">
            <dt>{t(key)}</dt>
            <dd data-testid={`costing-${key}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <h2 className="font-medium">{t("compare")}</h2>
      {rows.length === 0 ? (
        <p className="text-muted-foreground">{t("none")}</p>
      ) : (
        // One card per line instead of a table: four columns do not fit a phone.
        <ul className="flex flex-col gap-2">
          {rows.map((row) => {
            const over = row.varianceCents < 0;
            return (
              <li key={row.key} aria-label={row.name} className="flex flex-col gap-1 rounded-lg border p-3">
                <span className="font-medium break-words">{row.name}</span>
                <dl className="grid grid-cols-3 gap-1 text-sm">
                  <div className="min-w-0">
                    <dt className="text-muted-foreground">{t("rowBudget")}</dt>
                    <dd data-testid="row-budget" className="break-words">{usd(row.budgetCents)}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-muted-foreground">{t("rowActual")}</dt>
                    <dd data-testid="row-actual" className="break-words">{usd(row.actualCents)}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-muted-foreground">{t(over ? "rowOver" : "rowLeft")}</dt>
                    <dd data-testid="row-variance" data-over={over} className={`break-words ${over ? "font-semibold text-destructive" : ""}`}>
                      {usd(row.varianceCents)}
                    </dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
