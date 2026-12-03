import { getLocale, getTranslations } from "next-intl/server";
import { cn } from "cn";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { formatDate } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { todayIn } from "@/lib/proposals/rules";
import { byDate, isOverdue, timelineBars, weekRange } from "@/lib/schedule/tasks";
import { createServerSupabase } from "@/lib/supabase/server";
import { getJob } from "../get-job";
import { TaskCard } from "./task-card";
import { DeleteTaskForm, StatusButtons, TaskForm } from "./task-form";

export default async function SchedulePage({ params }: PageProps<"/jobs/[jobId]/schedule">) {
  const job = await getJob((await params).jobId);
  const { orgId, userId, role } = await requireCapability("tasks.read");
  const writes = can(role, "tasks.write");
  const t = await getTranslations("schedule");
  const locale = parseLocale(await getLocale());
  const supabase = await createServerSupabase();

  const [org, rows, names, subRows] = await Promise.all([
    supabase.from("organizations").select("timezone").eq("id", orgId).single(),
    supabase.from("tasks").select("*").eq("organization_id", orgId).eq("job_id", job.id).order("sort_order").order("created_at").order("id"),
    supabase.rpc("member_names", { p_org: orgId }),
    supabase.from("contacts").select("id, name").eq("organization_id", orgId).eq("type", "sub").order("name"),
  ]);
  if (org.error) throw new Error(`organization unavailable: ${org.error.message}`);
  if (rows.error) throw new Error(`tasks unavailable: ${rows.error.message}`);
  if (names.error) throw new Error(`member names unavailable: ${names.error.message}`);
  if (subRows.error) throw new Error(`contacts unavailable: ${subRows.error.message}`);

  const members = names.data
    .map((row) => ({ id: row.user_id, name: row.full_name || t("noName") }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const nameById = new Map([...members, ...subRows.data].map((a) => [a.id, a.name]));
  const today = todayIn(org.data.timezone, new Date());
  const tasks = rows.data
    .map((row) => ({
      id: row.id,
      title: row.title,
      notes: row.notes,
      status: row.status,
      startOn: row.start_on,
      dueOn: row.due_on,
      assigneeUserId: row.assignee_user_id,
      assigneeContactId: row.assignee_contact_id,
    }))
    .sort(byDate);

  // The timeline covers whole weeks, from the first dated day (or today) to the last one.
  const days = [today, ...tasks.flatMap((task) => [task.startOn, task.dueOn].filter((d) => d !== null))].sort();
  const range = { start: weekRange(days[0]).start, end: weekRange(days[days.length - 1]).end };
  const total = (Date.parse(range.end) - Date.parse(range.start)) / 86_400_000 + 1;
  const bars = new Map(timelineBars(tasks, range).map((bar) => [bar.id, bar]));
  const percent = (n: number) => `${(n / total) * 100}%`;

  return (
    <div className="flex flex-col gap-4">
      {writes && (
        <section>
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer font-medium">{t("new")}</summary>
            <div className="pt-4">
              <TaskForm jobId={job.id} members={members} subs={subRows.data} />
            </div>
          </details>
        </section>
      )}
      {tasks.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
      {bars.size > 0 && (
        <p className="text-sm text-muted-foreground">
          {t("timeline", { start: formatDate(range.start, locale), end: formatDate(range.end, locale) })}
        </p>
      )}
      <ol data-testid="task-list" className="flex flex-col gap-3">
        {tasks.map((task) => {
          const bar = bars.get(task.id);
          const assignee = task.assigneeUserId ?? task.assigneeContactId;
          const own = role === "field" && task.assigneeUserId === userId;
          return (
            <TaskCard key={task.id} task={task} today={today} context={assignee ? nameById.get(assignee) : t("nobody")}>
              {bar && (
                // One faint line starts each week.
                <div
                  aria-hidden
                  className="relative h-3 overflow-hidden rounded bg-muted bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px)]"
                  style={{ backgroundSize: `${percent(7)} 100%` }}
                >
                  <div
                    data-testid="task-bar"
                    className={cn(
                      "absolute inset-y-0 min-w-1 rounded",
                      isOverdue(task, today) ? "bg-destructive" : task.status === "done" ? "bg-muted-foreground" : "bg-primary",
                    )}
                    style={{ left: percent(bar.offsetDays), width: percent(bar.spanDays) }}
                  />
                </div>
              )}
              {(writes || own) && <StatusButtons id={task.id} status={task.status} />}
              {writes && (
                <details>
                  <summary className="cursor-pointer text-sm underline">{t("edit")}</summary>
                  <div className="flex flex-col gap-3 pt-3">
                    {/* The key brings the fields up to date after a status button. */}
                    <TaskForm key={task.status} jobId={job.id} members={members} subs={subRows.data} task={task} />
                    <DeleteTaskForm id={task.id} />
                  </div>
                </details>
              )}
            </TaskCard>
          );
        })}
      </ol>
    </div>
  );
}
