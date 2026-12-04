import { getLocale, getTranslations } from "next-intl/server";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { canManageCompany } from "@/lib/auth/members";
import { getSignedUrl } from "@/lib/files/server";
import { formatDate } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { todayIn } from "@/lib/proposals/rules";
import { createServerSupabase } from "@/lib/supabase/server";
import { getJob } from "../get-job";
import { DeleteLogForm, LogForm } from "./log-form";
import { PhotoGrid } from "./photo-grid";

export default async function DailyLogsPage({ params }: PageProps<"/jobs/[jobId]/logs">) {
  const job = await getJob((await params).jobId);
  const { orgId, userId, role } = await requireCapability("jobs.read");
  const writes = can(role, "logs.write");
  const t = await getTranslations("dailyLogs");
  const locale = parseLocale(await getLocale());
  const supabase = await createServerSupabase();

  const [org, logs, files, names] = await Promise.all([
    supabase.from("organizations").select("timezone").eq("id", orgId).single(),
    supabase.from("daily_logs").select("*").eq("organization_id", orgId).eq("job_id", job.id)
      .order("log_date", { ascending: false }).order("created_at", { ascending: false }),
    supabase.from("files").select("id, daily_log_id, storage_path, uploaded_by").eq("organization_id", orgId).eq("job_id", job.id)
      .not("daily_log_id", "is", null).order("created_at").order("id"),
    supabase.rpc("member_names", { p_org: orgId }),
  ]);
  if (org.error) throw new Error(`organization unavailable: ${org.error.message}`);
  if (logs.error) throw new Error(`daily logs unavailable: ${logs.error.message}`);
  if (files.error) throw new Error(`files unavailable: ${files.error.message}`);
  if (names.error) throw new Error(`member names unavailable: ${names.error.message}`);
  const nameById = new Map(names.data.map((row) => [row.user_id, row.full_name]));
  const today = todayIn(org.data.timezone, new Date());

  const photos = await Promise.all(
    // A missing object must not take the whole timeline down.
    files.data.map(async (file) => ({ ...file, url: await getSignedUrl(file.storage_path).catch(() => null) })),
  );

  return (
    <div className="flex flex-col gap-4">
      {writes && (
        <section className="flex flex-col gap-3 rounded-lg border p-3">
          <h2 className="font-medium">{t("new")}</h2>
          <LogForm orgId={orgId} jobId={job.id} today={today} />
        </section>
      )}
      {logs.data.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
      <ol className="flex flex-col gap-3">
        {logs.data.map((log) => {
          const date = formatDate(log.log_date, locale);
          // The author may only edit. The delete the database gives the author is the 10 minute undo of a failed save.
          const canChange = canManageCompany(role) || (writes && log.author_id === userId);
          return (
            <li key={log.id} aria-label={log.body} className="flex flex-col gap-2 rounded-lg border p-3">
              <p className="text-sm font-medium">
                {[date, log.author_id && nameById.get(log.author_id)].filter(Boolean).join(" · ")}
              </p>
              <p className="break-words whitespace-pre-wrap">{log.body}</p>
              <PhotoGrid
                photos={photos.flatMap((p) =>
                  p.daily_log_id === log.id && p.url
                    ? // Same rule as the files_delete policy.
                      [{ id: p.id, url: p.url, canDelete: canManageCompany(role) || (writes && p.uploaded_by === userId) }]
                    : [],
                )}
              />
              {canChange && (
                <>
                  <details>
                    <summary className="cursor-pointer text-sm underline">{t("edit")}</summary>
                    <div className="pt-3">
                      <LogForm orgId={orgId} jobId={job.id} today={today} log={{ id: log.id, logDate: log.log_date, body: log.body }} />
                    </div>
                  </details>
                  {canManageCompany(role) && <DeleteLogForm id={log.id} />}
                </>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
