import { ChartColumn, HardHat } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { getMembership, type Membership } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { hasJobs, loadAlerts, loadFirstName, loadToday } from "@/lib/dashboard/data";
import { dashboardBlocks } from "@/lib/dashboard/metrics";
import { todayIn } from "@/lib/proposals/rules";
import { loadMyTasks } from "@/lib/schedule/server";
import { AlertsBlock } from "./dashboard-blocks/alerts";
import { FieldBlock } from "./dashboard-blocks/field";
import { EmptyState, PageSkeleton } from "./dashboard-blocks/parts";
import { Hero } from "./home/hero";
import { loadOrg } from "./home/org";
import { Shortcuts } from "./home/shortcuts";
import { Today } from "./home/today";

/** The first screen after signing in. Which blocks, and so which data is read, depends on the role. */
export default async function Home() {
  const membership = await getMembership();
  const now = new Date();
  const [org, firstName] = await Promise.all([loadOrg(membership.orgId), loadFirstName(membership.userId)]);
  const t = await getTranslations("home");

  return (
    <main className="flex w-full max-w-6xl flex-col gap-4 p-4 md:p-8">
      <Hero company={org.name} firstName={firstName} timeZone={org.timezone} now={now} />
      <Shortcuts role={membership.role} />
      <Suspense fallback={<PageSkeleton label={t("title")} />}>
        <Content membership={membership} timeZone={org.timezone} today={todayIn(org.timezone, now)} />
      </Suspense>
    </main>
  );
}

async function Content({ membership, timeZone, today }: { membership: Membership; timeZone: string; today: string }) {
  const { orgId, userId, role } = membership;
  const t = await getTranslations("home");
  const formerMember = (await getTranslations("time"))("formerMember");

  // The field: its clock and its own tasks, nothing else.
  if (dashboardBlocks(role).includes("field")) {
    const tasks = await loadMyTasks(orgId, userId, today);
    return <FieldBlock orgId={orgId} userId={userId} tasks={tasks} today={today} changes={role === "field" || can(role, "tasks.write")} />;
  }

  const [alerts, day, anyJob] = await Promise.all([loadAlerts(membership, today, formerMember), loadToday(membership, today, formerMember), hasJobs(orgId)]);

  return (
    <>
      {!anyJob && can(role, "jobs.write") && (
        <section data-testid="home-empty" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
          <h2 className="text-lg font-semibold">{t("empty.title")}</h2>
          <EmptyState icon={HardHat} text={t("empty.text")}>
            <Link href="/jobs/new" className={buttonVariants({ className: "h-11 bg-brand px-5 text-brand-foreground hover:bg-brand/90" })}>
              {t("empty.action")}
            </Link>
          </EmptyState>
        </section>
      )}
      <AlertsBlock alerts={alerts} />
      <Today today={day} timeZone={timeZone} />
      <Link href="/dashboard" className={buttonVariants({ variant: "outline", className: "h-11 gap-2 self-start bg-card px-4" })}>
        <ChartColumn aria-hidden />
        {t("seeDashboard")}
      </Link>
    </>
  );
}
