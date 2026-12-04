import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { todayAndWeek } from "@/lib/dashboard/metrics";
import type { MyTask } from "@/lib/schedule/server";
import { MyTaskList } from "../my-week/task-list";
import { ClockPanel } from "../time/clock-panel";
import { Block } from "./parts";

/** The clock and my own tasks. No money here: the field never sees it. */
export async function FieldBlock({ orgId, userId, tasks, today, changes }: { orgId: string; userId: string; tasks: MyTask[]; today: string; changes: boolean }) {
  const t = await getTranslations("dashboard.field");
  const mine = todayAndWeek(tasks, today);
  const sections = [
    ["today", "noToday", "dashboard-my-today", mine.today],
    ["week", "noWeek", "dashboard-my-week", mine.week],
  ] as const;

  return (
    <>
      <ClockPanel orgId={orgId} userId={userId} />
      {sections.map(([title, none, testId, list]) => (
        <Block key={title} title={t(title)} testId={testId}>
          {list.length === 0 ? <p className="text-sm text-muted-foreground">{t(none)}</p> : <MyTaskList tasks={list} today={today} changes={changes} />}
        </Block>
      ))}
      <Link href="/my-week" className="w-fit underline">
        {t("allTasks")}
      </Link>
    </>
  );
}
