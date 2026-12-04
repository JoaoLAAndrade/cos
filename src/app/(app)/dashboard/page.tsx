import { ChartColumn, ChartNoAxesColumn } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { type Membership, requireCapability } from "@/lib/auth/active-org";
import { loadCost, loadJobCosts, loadMoney, loadProfit } from "@/lib/dashboard/data";
import { dashboardBlocks, type jobReports } from "@/lib/dashboard/metrics";
import { formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { todayIn } from "@/lib/proposals/rules";
import { CollectedChart, CostsChart } from "../dashboard-blocks/charts";
import { CostBlock, CostKpis } from "../dashboard-blocks/cost";
import { JobsBlock } from "../dashboard-blocks/jobs";
import { MoneyBlock } from "../dashboard-blocks/money";
import { Block, EmptyState, PageSkeleton } from "../dashboard-blocks/parts";
import { loadOrg } from "../home/org";

/** The numbers and charts. The field has none of them: this page is not found for it. */
export default async function DashboardPage() {
  const membership = await requireCapability("costing.cost");
  const t = await getTranslations("dashboard");
  const org = await loadOrg(membership.orgId);

  return (
    <main className="flex w-full max-w-6xl flex-col gap-4 p-4 md:p-8">
      <header className="flex flex-col">
        <h1 className="text-3xl font-bold">{t("title")}</h1>
        <p className="break-words text-muted-foreground">
          {org.name} · {t("subtitle")}
        </p>
      </header>
      <Suspense fallback={<PageSkeleton label={t("title")} />}>
        <Content membership={membership} timeZone={org.timezone} />
      </Suspense>
    </main>
  );
}

async function Content({ membership: { orgId, role }, timeZone }: { membership: Membership; timeZone: string }) {
  const t = await getTranslations("dashboard");
  const locale = parseLocale(await getLocale());
  const today = todayIn(timeZone, new Date());
  const blocks = dashboardBlocks(role);
  const formerMember = (await getTranslations("time"))("formerMember");

  const [money, profit, cost] = await Promise.all([
    blocks.includes("money") ? loadMoney(orgId, today) : null,
    blocks.includes("profit") ? loadProfit(orgId) : null,
    blocks.includes("cost") ? loadCost(orgId, today, formerMember) : null,
  ]);
  const jobs: ReturnType<typeof jobReports> = profit ?? cost?.jobs ?? (await loadJobCosts(orgId));
  const total = (key: "currentProfitCents" | "projectedProfitCents") => jobs.reduce((sum, job) => sum + job.report[key], 0);

  const monthName = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
  const months = money?.byMonth.map((m) => ({ label: monthName.format(new Date(`${m.month}-15T00:00:00Z`)), cents: m.cents }));

  return (
    <>
      {money && <MoneyBlock money={money} profit={profit ? { currentCents: total("currentProfitCents"), plannedCents: total("projectedProfitCents") } : undefined} />}
      {cost && <CostKpis cost={cost} />}
      <div className={months ? "grid items-start gap-4 xl:grid-cols-2" : "flex flex-col gap-4"}>
        {months && (
          <Block title={t("charts.collected")} icon={ChartColumn} testId="chart-collected">
            {months.every((m) => m.cents === 0) ? (
              <EmptyState icon={ChartColumn} text={t("charts.noCollected")} />
            ) : (
              <>
                <CollectedChart data={months} name={t("charts.amount")} />
                {/* The same numbers for screen readers. */}
                <table className="sr-only">
                  <caption>{t("charts.collected")}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("charts.month")}</th>
                      <th scope="col">{t("charts.amount")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {months.map((m) => (
                      <tr key={m.label}>
                        <th scope="row">{m.label}</th>
                        <td>{formatUSD(m.cents, locale)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </Block>
        )}
        <Block title={t("charts.costs")} icon={ChartNoAxesColumn} testId="chart-costs">
          {jobs.length === 0 ? (
            <EmptyState icon={ChartNoAxesColumn} text={t("noActiveJobs")} />
          ) : (
            <CostsChart
              data={jobs.map((job) => ({ name: job.name, planned: job.report.budgetCostCents, spent: job.report.actualCostCents }))}
              planned={t("costs.planned")}
              spent={t("costs.spent")}
            />
          )}
        </Block>
      </div>
      <JobsBlock jobs={jobs} profit={Boolean(profit)} />
      {cost && <CostBlock cost={cost} timeZone={timeZone} />}
    </>
  );
}
