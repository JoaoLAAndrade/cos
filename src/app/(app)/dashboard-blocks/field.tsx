import { CalendarCheck, CalendarDays, CircleCheck } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button";
import { todayAndWeek } from "@/lib/dashboard/metrics";
import type { MyTask } from "@/lib/schedule/server";
import { MyTaskList } from "../my-week/task-list";
import { ClockPanel } from "../time/clock-panel";
import { Block, EmptyState } from "./parts";

/** The clock and my own tasks. No money here: the field never sees it. */
export async function FieldBlock({ orgId, userId, tasks, today, changes }: { orgId: string; userId: string; tasks: MyTask[]; today: string; changes: boolean }) {
  const t = await getTranslations("dashboard.field");
  const mine = todayAndWeek(tasks, today);
  const sections = [
    ["today", "noToday", "dashboard-my-today", CalendarCheck, mine.today],
    ["week", "noWeek", "dashboard-my-week", CalendarDays, mine.week],
  ] as const;

  return (
    <div className="flex w-full max-w-2xl flex-col gap-4">
      <ClockPanel orgId={orgId} userId={userId} />
      {sections.map(([title, none, testId, icon, list]) => (
        <Block key={title} title={t(title)} icon={icon} testId={testId}>
          {list.length === 0 ? <EmptyState icon={CircleCheck} text={t(none)} /> : <MyTaskList tasks={list} today={today} changes={changes} />}
        </Block>
      ))}
      <Link href="/my-week" className={buttonVariants({ variant: "outline", className: "h-11 self-start bg-card px-4" })}>
        {t("allTasks")}
      </Link>
    </div>
  );
}
