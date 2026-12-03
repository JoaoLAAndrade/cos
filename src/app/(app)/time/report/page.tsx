import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Field } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { formatDate, formatTime } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { todayIn } from "@/lib/proposals/rules";
import { hoursBetween, isForgotten, mapsUrl, toLocalInput } from "@/lib/time/entries";
import { loadTimeReport } from "@/lib/time/report";
import { EditEntryForm } from "./edit-entry-form";

export default async function TimeReportPage({ searchParams }: PageProps<"/time/report">) {
  const { orgId, role } = await requireCapability("time.readAll");
  const t = await getTranslations("time");
  const locale = parseLocale(await getLocale());
  const query = await searchParams;
  const { tz, range, rows, totals, personName } = await loadTimeReport(orgId, query.start, query.end, t("formerMember"));
  const edits = can(role, "time.edit");
  const now = new Date();
  const day = (iso: string) => formatDate(todayIn(tz, new Date(iso)), locale);
  const when = (iso: string) => `${day(iso)} ${formatTime(iso, tz)}`;

  const place = (lat: number | null, lng: number | null) =>
    lat === null || lng === null ? (
      <span className="text-muted-foreground">{t("noLocation")}</span>
    ) : (
      <a href={mapsUrl(lat, lng)} target="_blank" rel="noreferrer" className="underline">
        {t("viewOnMap")}
      </a>
    );

  return (
    <main className="flex w-full max-w-4xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t("report")}</h1>
      <Link href="/time" className="text-sm underline">
        {t("back")}
      </Link>
      {/* The key refills the fields when the period in the address changes. */}
      <form key={`${range.start} ${range.end}`} className="grid grid-cols-2 gap-3 sm:flex sm:items-end">
        <Field id="start" label={t("from")}>
          <Input id="start" name="start" type="date" defaultValue={range.start} required />
        </Field>
        <Field id="end" label={t("to")}>
          <Input id="end" name="end" type="date" defaultValue={range.end} required />
        </Field>
        <Button type="submit" className="col-span-2 h-10">
          {t("show")}
        </Button>
      </form>

      {rows.length === 0 ? (
        <p className="text-muted-foreground">{t("none")}</p>
      ) : (
        <>
          <a href={`/api/time/report.csv?start=${range.start}&end=${range.end}`} download className="underline">
            {t("csv")}
          </a>
          <section className="flex flex-col gap-2">
            <h2 className="font-medium">{t("summary")}</h2>
            <ul data-testid="summary" className="flex flex-col gap-2">
              {totals.map((total) => (
                <li
                  key={`${total.userId} ${total.jobId}`}
                  aria-label={`${total.name} — ${total.job}`}
                  className="flex flex-wrap justify-between gap-2 rounded-lg border p-3"
                >
                  <div>
                    <p className="font-medium">{total.name}</p>
                    <p className="text-sm text-muted-foreground">{total.job}</p>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 text-right">
                    <dt className="text-sm text-muted-foreground">{t("hours")}</dt>
                    <dt className="text-sm text-muted-foreground">{t("days")}</dt>
                    <dd className="font-medium">{total.hours.toFixed(2)}</dd>
                    <dd data-testid="days" className="font-medium">
                      {total.days}
                    </dd>
                  </dl>
                </li>
              ))}
            </ul>
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="font-medium">{t("entries")}</h2>
            <ul data-testid="entries" className="flex flex-col gap-3">
              {rows.map((row) => (
                <li key={row.id} className="flex flex-col gap-2 rounded-lg border p-3">
                  <p className="font-medium">
                    {personName(row.user_id)} <span className="font-normal text-muted-foreground">· {row.jobs?.name}</span>
                  </p>
                  <p className="flex flex-wrap gap-x-2 text-sm">
                    <span>
                      {t("in")}: {when(row.clock_in_at)}
                    </span>
                    {place(row.in_lat, row.in_lng)}
                  </p>
                  {row.clock_out_at ? (
                    <p className="flex flex-wrap gap-x-2 text-sm">
                      <span>
                        {t("out")}: {when(row.clock_out_at)} ({hoursBetween(row.clock_in_at, row.clock_out_at).toFixed(2)} h)
                      </span>
                      {place(row.out_lat, row.out_lng)}
                    </p>
                  ) : isForgotten({ clockInAt: row.clock_in_at, clockOutAt: null }, now) ? (
                    <p className="text-sm font-medium text-destructive">{t("forgot")}</p>
                  ) : (
                    <p className="text-sm">{t("stillOpen")}</p>
                  )}
                  {row.edited_at && (
                    <p data-testid="correction" className="text-sm text-muted-foreground">
                      {t("corrected", { name: personName(row.edited_by!), date: day(row.edited_at), reason: row.edit_reason! })}
                    </p>
                  )}
                  {edits && (
                    <details>
                      <summary className="cursor-pointer text-sm underline">{t("correct")}</summary>
                      <div className="pt-3">
                        {/* The key brings the fields up to date after a correction. */}
                        <EditEntryForm
                          key={row.updated_at}
                          id={row.id}
                          clockIn={toLocalInput(row.clock_in_at, tz)}
                          clockOut={row.clock_out_at ? toLocalInput(row.clock_out_at, tz) : ""}
                        />
                      </div>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
