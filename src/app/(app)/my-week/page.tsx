import { getTranslations } from "next-intl/server";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { todayIn } from "@/lib/proposals/rules";
import { loadMyTasks } from "@/lib/schedule/server";
import { myWeek } from "@/lib/schedule/tasks";
import { createServerSupabase } from "@/lib/supabase/server";
import { MyTaskList } from "./task-list";

export default async function MyWeekPage() {
  const { orgId, userId, role } = await requireCapability("tasks.read");
  const changes = role === "field" || can(role, "tasks.write");
  const t = await getTranslations("myWeek");
  const supabase = await createServerSupabase();

  const org = await supabase.from("organizations").select("timezone").eq("id", orgId).single();
  if (org.error) throw new Error(`organization unavailable: ${org.error.message}`);
  const today = todayIn(org.data.timezone, new Date());
  const week = myWeek(await loadMyTasks(orgId, userId, today), today);
  const groups = (["overdue", "upcoming", "undated"] as const).filter((key) => week[key].length > 0);

  return (
    <main className="flex w-full max-w-4xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {groups.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
      {groups.map((key) => (
        <section key={key} className="flex flex-col gap-3">
          <h2 className="font-medium">{t(key)}</h2>
          <MyTaskList tasks={week[key]} today={today} changes={changes} />
        </section>
      ))}
    </main>
  );
}
