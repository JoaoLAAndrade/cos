import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { todayIn } from "@/lib/proposals/rules";
import { myWeek } from "@/lib/schedule/tasks";
import { createServerSupabase } from "@/lib/supabase/server";
import { TaskCard } from "../jobs/[jobId]/schedule/task-card";
import { StatusButtons } from "../jobs/[jobId]/schedule/task-form";

export default async function MyWeekPage() {
  const { orgId, userId, role } = await requireCapability("tasks.read");
  const changes = role === "field" || can(role, "tasks.write");
  const t = await getTranslations("myWeek");
  const supabase = await createServerSupabase();

  const org = await supabase.from("organizations").select("timezone").eq("id", orgId).single();
  if (org.error) throw new Error(`organization unavailable: ${org.error.message}`);
  const today = todayIn(org.data.timezone, new Date());
  const rows = await supabase
    .from("tasks")
    .select("*, jobs(name)")
    .eq("organization_id", orgId)
    .eq("assignee_user_id", userId)
    // Old finished tasks stay out of the answer.
    .or(`status.neq.done,start_on.gte.${today},due_on.gte.${today}`)
    .order("sort_order")
    .order("created_at")
    .order("id");
  if (rows.error) throw new Error(`tasks unavailable: ${rows.error.message}`);

  const week = myWeek(
    rows.data.map((row) => ({
      id: row.id,
      jobId: row.job_id,
      jobName: row.jobs?.name,
      title: row.title,
      notes: row.notes,
      status: row.status,
      startOn: row.start_on,
      dueOn: row.due_on,
    })),
    today,
  );
  const groups = (["overdue", "upcoming", "undated"] as const).filter((key) => week[key].length > 0);

  return (
    <main className="flex w-full max-w-4xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {groups.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
      {groups.map((key) => (
        <section key={key} className="flex flex-col gap-3">
          <h2 className="font-medium">{t(key)}</h2>
          <ul className="flex flex-col gap-3">
            {week[key].map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                today={today}
                context={
                  <Link href={`/jobs/${task.jobId}/schedule`} className="underline">
                    {task.jobName}
                  </Link>
                }
              >
                {changes && <StatusButtons id={task.id} status={task.status} />}
              </TaskCard>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
