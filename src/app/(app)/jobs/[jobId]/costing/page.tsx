import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { requireCapability } from "@/lib/auth/active-org";
import { invoiceSums, jobCostingReport } from "@/lib/costing/report";
import { formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { bpToPercent } from "@/lib/settings/org";
import type { Database } from "@/lib/supabase/database.types";
import { createServerSupabase } from "@/lib/supabase/server";
import { getJob } from "../get-job";
import { costingView } from "../tabs";

export default async function CostingPage({ params }: PageProps<"/jobs/[jobId]/costing">) {
  const job = await getJob((await params).jobId);
  const { orgId, role } = await requireCapability("costing.cost");
  const full = costingView(role) === "full";
  const t = await getTranslations("costing");
  const types = await getTranslations("catalog.costTypes");
  const locale = parseLocale(await getLocale());
  const usd = (cents: number) => formatUSD(cents, locale);
  const supabase = await createServerSupabase();

  const [expenses, bills, codes] = await Promise.all([
    supabase.from("job_expenses").select("cost_code_id, cost_type, amount_cents").eq("organization_id", orgId).eq("job_id", job.id),
    supabase.from("bills").select("cost_code_id, cost_type, status, amount_cents, paid_cents").eq("organization_id", orgId).eq("job_id", job.id),
    supabase.from("cost_codes").select("id, code, name").eq("organization_id", orgId),
  ]);
  if (expenses.error) throw new Error(`expenses unavailable: ${expenses.error.message}`);
  if (bills.error) throw new Error(`bills unavailable: ${bills.error.message}`);
  if (codes.error) throw new Error(`cost codes unavailable: ${codes.error.message}`);
  const { sold, budgetLines, originalContractCents, changeOrdersCents, invoices } = full
    ? await salesSide(supabase, orgId, job.id)
    : await costSide(supabase, job.id);

  const report = jobCostingReport({
    budgetLines,
    expenses: expenses.data.map((e) => ({ costCodeId: e.cost_code_id, costType: e.cost_type, amountCents: e.amount_cents })),
    bills: bills.data.map((b) => ({ costCodeId: b.cost_code_id, costType: b.cost_type, status: b.status, amountCents: b.amount_cents, paidCents: b.paid_cents })),
    originalContractCents,
    changeOrdersCents,
    ...invoiceSums(invoices),
  });

  const cost = [
    ["planned", report.budgetCostCents],
    ["spent", report.actualCostCents],
  ] as const;
  const main = full ? ([["sold", report.revisedContractCents], ...cost, ["received", report.collectedCents]] as const) : cost;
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
      {!sold && <p className="text-muted-foreground">{t("notSold")}</p>}
      <dl className="grid grid-cols-2 gap-2">
        {main.map(([key, cents]) => (
          <div key={key} className="min-w-0 rounded-lg border p-3">
            <dt className="text-sm text-muted-foreground">{t(!full && key === "planned" ? "plannedCost" : key)}</dt>
            <dd data-testid={`costing-${key}`} className="text-lg font-semibold break-words">{usd(cents)}</dd>
          </div>
        ))}
        {full && (
          <div className="col-span-2 rounded-lg border-2 border-primary p-3">
            <dt className="font-medium">{t("profit")}</dt>
            <dd data-testid="costing-profit" className={`text-3xl font-semibold ${report.currentProfitCents < 0 ? "text-destructive" : ""}`}>
              {usd(report.currentProfitCents)}
            </dd>
            <dd className="text-sm text-muted-foreground">{t("profitHint")}</dd>
          </div>
        )}
      </dl>
      {full && (
        <dl className="flex flex-col gap-1 rounded-lg border p-3">
          {details.map(([key, value]) => (
            <div key={key} className="flex justify-between gap-3">
              <dt>{t(key)}</dt>
              <dd data-testid={`costing-${key}`}>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <section className="flex flex-col gap-1 rounded-lg border p-3">
        <h2 className="font-medium">{t("bills")}</h2>
        <dl className="flex flex-col gap-1">
          {([["billsApproved", report.billsApprovedCents], ["paidToVendors", report.paidToVendorsCents]] as const).map(([key, cents]) => (
            <div key={key} className="flex justify-between gap-3">
              <dt>{t(key)}</dt>
              <dd data-testid={`costing-${key}`}>{usd(cents)}</dd>
            </div>
          ))}
        </dl>
        <Link href={`/jobs/${job.id}/bills`} className="w-fit py-1 text-sm underline">{t("seeBills")}</Link>
      </section>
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

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>;
type Side = {
  sold: boolean;
  budgetLines: { costCodeId: string | null; costType: Database["public"]["Enums"]["cost_type"]; costCents: number; priceCents: number }[];
  originalContractCents: number;
  changeOrdersCents: number;
  invoices: Parameters<typeof invoiceSums>[0];
};

/** Everything, for the roles that may see what was sold. */
async function salesSide(supabase: Supabase, orgId: string, jobId: string): Promise<Side> {
  const [budget, totals, invoices] = await Promise.all([
    supabase.from("budgets").select("id").eq("organization_id", orgId).eq("job_id", jobId).maybeSingle(),
    supabase.from("job_contract_totals").select("*").eq("organization_id", orgId).eq("job_id", jobId).maybeSingle(),
    supabase.from("invoices").select("status, total_cents, paid_cents").eq("organization_id", orgId).eq("job_id", jobId),
  ]);
  if (budget.error) throw new Error(`budget unavailable: ${budget.error.message}`);
  if (totals.error) throw new Error(`contract totals unavailable: ${totals.error.message}`);
  if (invoices.error) throw new Error(`invoices unavailable: ${invoices.error.message}`);
  const lines = budget.data
    ? await supabase.from("budget_lines").select("cost_code_id, cost_type, cost_cents, price_cents")
        .eq("organization_id", orgId).eq("budget_id", budget.data.id).order("created_at").order("id")
    : { data: [], error: null };
  if (lines.error) throw new Error(`budget lines unavailable: ${lines.error.message}`);
  return {
    sold: Boolean(budget.data),
    budgetLines: lines.data.map((l) => ({ costCodeId: l.cost_code_id, costType: l.cost_type, costCents: l.cost_cents, priceCents: l.price_cents })),
    originalContractCents: totals.data?.original_cents ?? 0,
    changeOrdersCents: totals.data?.change_orders_cents ?? 0,
    invoices: invoices.data,
  };
}

/** Planned cost only: the database function never returns a price. */
async function costSide(supabase: Supabase, jobId: string): Promise<Side> {
  const lines = await supabase.rpc("job_cost_budget", { p_job: jobId });
  if (lines.error) throw new Error(`budget cost unavailable: ${lines.error.message}`);
  return {
    sold: lines.data.length > 0,
    budgetLines: lines.data.map((l) => ({ costCodeId: l.cost_code_id, costType: l.cost_type, costCents: l.cost_cents, priceCents: 0 })),
    originalContractCents: 0,
    changeOrdersCents: 0,
    invoices: [],
  };
}
