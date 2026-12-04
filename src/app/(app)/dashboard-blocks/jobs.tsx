import { BriefcaseBusiness, HardHat } from "lucide-react";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { cn } from "cn";
import { buttonVariants } from "@/components/ui/button";
import { type jobReports, spentProgress } from "@/lib/dashboard/metrics";
import { formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { Block, EmptyState } from "./parts";

/** Active jobs with how much of the planned cost is gone. Profit only with `profit` (dashboard.profit). */
export async function JobsBlock({ jobs, profit }: { jobs: ReturnType<typeof jobReports>; profit: boolean }) {
  const t = await getTranslations("dashboard");
  const locale = parseLocale(await getLocale());

  return (
    <Block title={profit ? t("profit.title") : t("jobs.title")} icon={BriefcaseBusiness} testId={profit ? "dashboard-profit" : "dashboard-costs"}>
      {jobs.length === 0 && (
        <EmptyState icon={HardHat} text={t("noActiveJobs")}>
          <Link href="/jobs" className={buttonVariants({ variant: "outline", className: "h-11 px-4" })}>
            {t("charts.openJobs")}
          </Link>
        </EmptyState>
      )}
      <ul className="grid gap-3 tabular-nums empty:hidden lg:grid-cols-2">
        {jobs.map(({ id, name, report }) => {
          const { percent, over } = spentProgress(report.budgetCostCents, report.actualCostCents);
          const figures: [string, string, number, boolean][] = [
            ["cost-planned", t("costs.planned"), report.budgetCostCents, false],
            ["cost-spent", t("costs.spent"), report.actualCostCents, over],
          ];
          if (profit) {
            figures.push(
              ["profit-planned", t("profit.planned"), report.projectedProfitCents, report.projectedProfitCents < 0],
              ["profit-real", t("profit.real"), report.currentProfitCents, report.currentProfitCents < 0],
            );
          }
          return (
            <li key={id} aria-label={name} className="flex min-w-0 flex-col gap-3 rounded-lg border p-4">
              <Link href={`/jobs/${id}/costing`} className="font-semibold break-words underline-offset-4 hover:underline">
                {name}
              </Link>
              <div className="flex flex-col gap-1">
                <div role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-2.5 overflow-hidden rounded-full bg-muted">
                  <div className={cn("h-full rounded-full", over ? "bg-destructive" : "bg-chart-1")} style={{ width: `${percent}%` }} />
                </div>
                <p className={cn("text-sm", over ? "font-semibold text-destructive" : "text-muted-foreground")}>{over ? t("jobs.over") : t("jobs.used", { percent })}</p>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                {figures.map(([testId, label, cents, alert]) => (
                  <div key={testId} className="min-w-0">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd data-testid={testId} className={cn("font-medium break-words", alert && "font-semibold text-destructive")}>
                      {formatUSD(cents, locale)}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          );
        })}
      </ul>
      {profit && jobs.length > 0 && <p className="text-sm text-muted-foreground">{t("profit.hint")}</p>}
    </Block>
  );
}
