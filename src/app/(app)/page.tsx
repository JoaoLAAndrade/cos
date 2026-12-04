import { getTranslations } from "next-intl/server";
import { getMembership } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { loadAlerts, loadCost, loadMoney, loadProfit } from "@/lib/dashboard/data";
import { dashboardBlocks } from "@/lib/dashboard/metrics";
import { todayIn } from "@/lib/proposals/rules";
import { loadMyTasks } from "@/lib/schedule/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { AlertsBlock } from "./dashboard-blocks/alerts";
import { CostBlock } from "./dashboard-blocks/cost";
import { FieldBlock } from "./dashboard-blocks/field";
import { MoneyBlock, ProfitBlock } from "./dashboard-blocks/money";

/** The company dashboard. Which blocks, and so which data is read, depends on the role. */
export default async function Home() {
  const membership = await getMembership();
  const { orgId, userId, role } = membership;
  const supabase = await createServerSupabase();
  const { data: org, error } = await supabase.from("organizations").select("name, timezone").eq("id", orgId).single();
  if (error) throw new Error(`organization unavailable: ${error.message}`);
  const today = todayIn(org.timezone, new Date());
  const formerMember = (await getTranslations("time"))("formerMember");
  const blocks = dashboardBlocks(role);

  const [alerts, money, profit, cost, tasks] = await Promise.all([
    blocks.includes("alerts") ? loadAlerts(membership, today, formerMember) : null,
    blocks.includes("money") ? loadMoney(orgId, today) : null,
    blocks.includes("profit") ? loadProfit(orgId) : null,
    blocks.includes("cost") ? loadCost(orgId, today, formerMember) : null,
    blocks.includes("field") ? loadMyTasks(orgId, userId, today) : null,
  ]);

  return (
    <main className="flex w-full max-w-2xl flex-col gap-6 p-4">
      <h1 className="text-2xl font-semibold break-words">{org.name}</h1>
      {money && <MoneyBlock money={money} />}
      {alerts && <AlertsBlock alerts={alerts} />}
      {profit && <ProfitBlock jobs={profit} />}
      {cost && <CostBlock cost={cost} timeZone={org.timezone} />}
      {tasks && <FieldBlock orgId={orgId} userId={userId} tasks={tasks} today={today} changes={role === "field" || can(role, "tasks.write")} />}
    </main>
  );
}
