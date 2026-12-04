import { ArrowDownToLine, ArrowUpFromLine, Handshake, TrendingUp, Wallet } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import type { loadMoney } from "@/lib/dashboard/data";
import { formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { Kpi, KpiGrid } from "./kpi";

/** The big numbers. `profit` is only passed for who may see it (dashboard.profit). */
export async function MoneyBlock({ money, profit }: { money: Awaited<ReturnType<typeof loadMoney>>; profit?: { currentCents: number; plannedCents: number } }) {
  const t = await getTranslations("dashboard");
  const locale = parseLocale(await getLocale());
  const usd = (cents: number) => formatUSD(cents, locale);

  return (
    <KpiGrid label={t("money.title")}>
      <Kpi
        icon={ArrowDownToLine}
        label={t("money.receivable")}
        testId="dashboard-receivable"
        value={usd(money.receivable.openCents)}
        note={{ label: t("money.overdue"), testId: "dashboard-overdue", value: usd(money.receivable.overdueCents), alert: money.receivable.overdueCents > 0 }}
      />
      <Kpi
        icon={ArrowUpFromLine}
        label={t("money.payable")}
        testId="dashboard-payable"
        value={usd(money.payable.approvedUnpaidCents)}
        note={{ label: t("money.due7"), testId: "dashboard-due7", value: usd(money.payable.dueIn7DaysCents) }}
      />
      <Kpi
        icon={Handshake}
        label={t("money.soldMonth")}
        testId="dashboard-sold-month"
        value={usd(money.soldMonthCents)}
        note={{ label: t("money.soldYear"), testId: "dashboard-sold-year", value: usd(money.soldYearCents) }}
      />
      <Kpi icon={Wallet} label={t("money.collected")} testId="dashboard-collected" value={usd(money.collectedCents)} />
      {profit && (
        <Kpi
          highlight
          icon={TrendingUp}
          label={t("kpi.profit")}
          testId="dashboard-profit-total"
          value={usd(profit.currentCents)}
          alert={profit.currentCents < 0}
          note={{ label: t("kpi.profitPlanned"), testId: "dashboard-profit-planned-total", value: usd(profit.plannedCents) }}
        />
      )}
    </KpiGrid>
  );
}
