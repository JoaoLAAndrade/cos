import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { loadCost } from "@/lib/dashboard/data";
import { formatDate, formatTime, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { Block, LinkList } from "./parts";

export async function CostBlock({ cost, timeZone }: { cost: Awaited<ReturnType<typeof loadCost>>; timeZone: string }) {
  const t = await getTranslations("dashboard");
  const locale = parseLocale(await getLocale());

  return (
    <>
      <Block title={t("costs.title")} testId="dashboard-costs">
        {cost.jobs.length === 0 && <p className="text-sm text-muted-foreground">{t("noActiveJobs")}</p>}
        <ul className="flex flex-col gap-2 tabular-nums">
          {cost.jobs.map(({ id, name, report }) => (
            <li key={id} aria-label={name} className="flex flex-col gap-1 rounded-lg border p-3">
              <Link href={`/jobs/${id}/costing`} className="font-medium break-words underline">
                {name}
              </Link>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                {([["planned", report.budgetCostCents], ["spent", report.actualCostCents]] as const).map(([key, cents]) => (
                  <div key={key} className="min-w-0">
                    <dt className="text-muted-foreground">{t(`costs.${key}`)}</dt>
                    <dd data-testid={`cost-${key}`} className={`break-words ${key === "spent" && cents > report.budgetCostCents ? "font-semibold text-destructive" : ""}`}>
                      {formatUSD(cents, locale)}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      </Block>
      <Block title={t("lateTasks.title")} testId="dashboard-late-tasks">
        <LinkList
          none={t("lateTasks.none")}
          items={cost.lateTasks.map((task) => ({
            id: task.id,
            href: `/jobs/${task.jobId}/schedule`,
            title: task.title,
            detail: `${task.job} · ${t("lateTasks.due", { date: formatDate(task.dueOn, locale) })}`,
          }))}
        />
      </Block>
      <Block title={t("onClock.title")} testId="dashboard-on-clock">
        <LinkList
          none={t("onClock.none")}
          items={cost.onClock.map((e) => ({
            id: e.id,
            href: "/time/report",
            title: e.name,
            detail: `${e.job} · ${t("onClock.since", { time: formatTime(e.clockInAt, timeZone) })}`,
          }))}
        />
      </Block>
      <Block title={t("orders.title")} testId="dashboard-orders">
        <LinkList
          none={t("orders.none")}
          items={cost.orders.map((o) => ({ id: o.id, href: `/jobs/${o.jobId}/purchase-orders/${o.id}`, title: `${o.number} · ${o.vendor}`, detail: o.job }))}
        />
      </Block>
    </>
  );
}
