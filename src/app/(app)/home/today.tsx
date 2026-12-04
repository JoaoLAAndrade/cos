import { CalendarCheck, CircleCheck, Clock, Receipt } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import type { loadToday } from "@/lib/dashboard/data";
import { formatDate, formatTime, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { Block, LinkList } from "../dashboard-blocks/parts";

/** What is happening today. A list the role may not see arrives as null and is not drawn. */
export async function Today({ today, timeZone }: { today: Awaited<ReturnType<typeof loadToday>>; timeZone: string }) {
  const t = await getTranslations("home.today");
  const locale = parseLocale(await getLocale());

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[repeat(auto-fit,minmax(18rem,1fr))]">
      <Block title={t("tasks")} icon={CalendarCheck} testId="home-tasks">
        <LinkList
          icon={CircleCheck}
          none={t("noTasks")}
          items={today.tasks.map((task) => ({
            id: task.id,
            href: `/jobs/${task.jobId}/schedule`,
            title: task.title,
            detail: [task.job, task.dueOn && t("due", { date: formatDate(task.dueOn, locale) })].filter(Boolean).join(" · "),
            flag: task.late ? t("late") : undefined,
          }))}
        />
      </Block>
      {today.onClock && (
        <Block title={t("onClock")} icon={Clock} testId="home-on-clock">
          <LinkList
            icon={Clock}
            none={t("noOnClock")}
            items={today.onClock.map((e) => ({
              id: e.id,
              href: "/time/report",
              title: e.name,
              detail: `${e.job} · ${t("since", { time: formatTime(e.clockInAt, timeZone) })}`,
            }))}
          />
        </Block>
      )}
      {today.bills && (
        <Block title={t("bills")} icon={Receipt} testId="home-bills-due">
          <LinkList
            icon={CircleCheck}
            none={t("noBills")}
            items={today.bills.map((b) => ({
              id: b.id,
              href: `/bills/${b.id}`,
              title: b.vendor,
              detail: t("due", { date: formatDate(b.dueOn!, locale) }),
              value: formatUSD(b.balanceCents, locale),
              flag: b.late ? t("late") : undefined,
            }))}
          />
        </Block>
      )}
    </div>
  );
}
