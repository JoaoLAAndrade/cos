import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { formatDate, formatTime } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { todayIn } from "@/lib/proposals/rules";
import { createServerSupabase } from "@/lib/supabase/server";
import { ClockButton } from "./clock-button";

export default async function TimePage() {
  const { orgId, userId, role } = await requireCapability("time.own");
  const t = await getTranslations("time");
  const locale = parseLocale(await getLocale());
  const supabase = await createServerSupabase();

  const mine = () =>
    supabase.from("time_entries").select("job_id, clock_in_at, in_location_status, jobs(name)").eq("organization_id", orgId).eq("user_id", userId);
  const [org, jobs, openRows, lastRows] = await Promise.all([
    supabase.from("organizations").select("timezone").eq("id", orgId).single(),
    supabase.from("jobs").select("id, name").eq("organization_id", orgId).neq("status", "lost").order("name").order("id"),
    mine().is("clock_out_at", null).limit(1),
    mine().order("clock_in_at", { ascending: false }).limit(1),
  ]);
  if (org.error) throw new Error(`organization unavailable: ${org.error.message}`);
  if (jobs.error) throw new Error(`jobs unavailable: ${jobs.error.message}`);
  if (openRows.error) throw new Error(`time entry unavailable: ${openRows.error.message}`);
  if (lastRows.error) throw new Error(`time entry unavailable: ${lastRows.error.message}`);

  const tz = org.data.timezone;
  const open = openRows.data[0];
  // The job of last time is already chosen, so most days take one tap.
  const lastJob = jobs.data.find((job) => job.id === lastRows.data[0]?.job_id) ?? (jobs.data.length === 1 ? jobs.data[0] : undefined);
  const openedOn = open && todayIn(tz, new Date(open.clock_in_at));

  return (
    <main className="flex w-full max-w-md flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {open && (
        <section className="flex flex-col gap-1 rounded-lg border p-4">
          <p className="text-xl font-semibold">
            {openedOn === todayIn(tz, new Date())
              ? t("since", { time: formatTime(open.clock_in_at, tz) })
              : t("sinceDay", { time: formatTime(open.clock_in_at, tz), date: formatDate(openedOn!, locale) })}
          </p>
          <p className="text-muted-foreground">{open.jobs?.name}</p>
          {open.in_location_status !== "ok" && <p className="text-sm">{t("openWithoutLocation")}</p>}
        </section>
      )}
      {!open && jobs.data.length === 0 ? (
        <p className="text-muted-foreground">{t("noJobs")}</p>
      ) : (
        <ClockButton open={Boolean(open)} jobs={jobs.data} defaultJobId={lastJob?.id ?? ""} />
      )}
      {can(role, "time.readAll") && (
        <Link href="/time/report" className="underline">
          {t("report")}
        </Link>
      )}
    </main>
  );
}
