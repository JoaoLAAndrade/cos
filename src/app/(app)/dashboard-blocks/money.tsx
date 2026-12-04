import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { loadMoney, loadProfit } from "@/lib/dashboard/data";
import { formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { Block, Figure } from "./parts";

export async function MoneyBlock({ money }: { money: Awaited<ReturnType<typeof loadMoney>> }) {
  const t = await getTranslations("dashboard.money");
  const locale = parseLocale(await getLocale());
  const figures = [
    ["receivable", "receivable", money.receivable.openCents],
    ["overdue", "overdue", money.receivable.overdueCents],
    ["payable", "payable", money.payable.approvedUnpaidCents],
    ["due7", "due7", money.payable.dueIn7DaysCents],
    ["soldMonth", "sold-month", money.soldMonthCents],
    ["soldYear", "sold-year", money.soldYearCents],
    ["collected", "collected", money.collectedCents],
  ] as const;

  return (
    <Block title={t("title")}>
      <dl className="grid grid-cols-2 gap-2 tabular-nums">
        {figures.map(([key, id, cents]) => (
          <Figure key={key} label={t(key)} testId={`dashboard-${id}`} value={formatUSD(cents, locale)} alert={key === "overdue" && cents > 0} />
        ))}
      </dl>
    </Block>
  );
}

/** Owners and admins only: the caller checks dashboard.profit. */
export async function ProfitBlock({ jobs }: { jobs: Awaited<ReturnType<typeof loadProfit>> }) {
  const t = await getTranslations("dashboard");
  const locale = parseLocale(await getLocale());

  return (
    <Block title={t("profit.title")} testId="dashboard-profit">
      {jobs.length === 0 && <p className="text-sm text-muted-foreground">{t("noActiveJobs")}</p>}
      <ul className="flex flex-col gap-2 tabular-nums">
        {jobs.map(({ id, name, report }) => (
          <li key={id} aria-label={name} className="flex flex-col gap-1 rounded-lg border p-3">
            <Link href={`/jobs/${id}/costing`} className="font-medium break-words underline">
              {name}
            </Link>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              {([["planned", report.projectedProfitCents], ["real", report.currentProfitCents]] as const).map(([key, cents]) => (
                <div key={key} className="min-w-0">
                  <dt className="text-muted-foreground">{t(`profit.${key}`)}</dt>
                  <dd data-testid={`profit-${key}`} className={`break-words ${cents < 0 ? "font-semibold text-destructive" : ""}`}>
                    {formatUSD(cents, locale)}
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      {jobs.length > 0 && <p className="text-sm text-muted-foreground">{t("profit.hint")}</p>}
    </Block>
  );
}
