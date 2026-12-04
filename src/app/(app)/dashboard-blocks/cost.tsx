import { CalendarX, ClipboardCheck, Clock, FileClock, HardHat, PackageCheck, Timer, Wallet } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import type { loadCost } from "@/lib/dashboard/data";
import { formatDate, formatTime, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { Kpi, KpiGrid } from "./kpi";
import { Block, LinkList } from "./parts";

type Cost = Awaited<ReturnType<typeof loadCost>>;

/** The project manager's big numbers: cost, never sale or profit. */
export async function CostKpis({ cost }: { cost: Cost }) {
  const t = await getTranslations("dashboard");
  const locale = parseLocale(await getLocale());
  const total = (key: "budgetCostCents" | "actualCostCents") => formatUSD(cost.jobs.reduce((sum, job) => sum + job.report[key], 0), locale);

  return (
    <KpiGrid label={t("costs.title")}>
      <Kpi icon={ClipboardCheck} label={t("kpi.plannedCost")} testId="dashboard-total-planned" value={total("budgetCostCents")} />
      <Kpi icon={Wallet} label={t("kpi.spentCost")} testId="dashboard-total-spent" value={total("actualCostCents")} />
      <Kpi icon={CalendarX} label={t("kpi.lateTasks")} testId="dashboard-total-late" value={String(cost.lateTasks.length)} alert={cost.lateTasks.length > 0} />
      <Kpi icon={Timer} label={t("kpi.onClock")} testId="dashboard-total-on-clock" value={String(cost.onClock.length)} />
    </KpiGrid>
  );
}

export async function CostBlock({ cost, timeZone }: { cost: Cost; timeZone: string }) {
  const t = await getTranslations("dashboard");
  const locale = parseLocale(await getLocale());

  return (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      <Block title={t("lateTasks.title")} icon={FileClock} testId="dashboard-late-tasks">
        <LinkList
          icon={HardHat}
          none={t("lateTasks.none")}
          items={cost.lateTasks.map((task) => ({
            id: task.id,
            href: `/jobs/${task.jobId}/schedule`,
            title: task.title,
            detail: `${task.job} · ${t("lateTasks.due", { date: formatDate(task.dueOn, locale) })}`,
          }))}
        />
      </Block>
      <Block title={t("onClock.title")} icon={Clock} testId="dashboard-on-clock">
        <LinkList
          icon={Clock}
          none={t("onClock.none")}
          items={cost.onClock.map((e) => ({
            id: e.id,
            href: "/time/report",
            title: e.name,
            detail: `${e.job} · ${t("onClock.since", { time: formatTime(e.clockInAt, timeZone) })}`,
          }))}
        />
      </Block>
      <Block title={t("orders.title")} icon={PackageCheck} testId="dashboard-orders">
        <LinkList
          icon={PackageCheck}
          none={t("orders.none")}
          items={cost.orders.map((o) => ({ id: o.id, href: `/jobs/${o.jobId}/purchase-orders/${o.id}`, title: `${o.number} · ${o.vendor}`, detail: o.job }))}
        />
      </Block>
    </div>
  );
}
