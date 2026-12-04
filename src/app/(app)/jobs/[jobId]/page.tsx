import Link from "next/link";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { getLocale, getTranslations } from "next-intl/server";
import { formatDate } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { bpToPercent } from "@/lib/settings/org";
import { getJob } from "./get-job";
import { StatusForm } from "./status-form";
import { WaiverDetailsForm } from "./waiver-details-form";

export default async function JobSummaryPage({ params }: PageProps<"/jobs/[jobId]">) {
  // Pages check on their own: layouts are not re-run on every navigation.
  const job = await getJob((await params).jobId);
  const { role } = await requireCapability("jobs.read");
  const t = await getTranslations("jobs");
  const locale = parseLocale(await getLocale());
  const date = (value: string | null) => (value ? formatDate(value, locale) : "—");
  const address = [job.address_line1, job.address_line2, job.city, job.state, job.zip].filter(Boolean).join(", ");

  const rows: [string, React.ReactNode][] = [
    [
      t("customer"),
      job.contacts && (
        <Link href={`/contacts/${job.contacts.id}`} className="underline">
          {job.contacts.name}
        </Link>
      ),
    ],
    [t("address"), address || "—"],
    [t("depositPercent"), `${bpToPercent(job.deposit_bp)}%`],
    [t("startDate"), date(job.start_date)],
    [t("endDate"), date(job.end_date)],
  ];

  return (
    <div className="flex max-w-xl flex-col gap-6">
      <dl className="flex flex-col gap-3">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {can(role, "jobs.write") ? (
        <>
          <StatusForm key={job.id} jobId={job.id} status={job.status} />
          <WaiverDetailsForm key={`waiver-${job.id}`} jobId={job.id} values={job} />
        </>
      ) : (
        <p>{t(`statuses.${job.status}`)}</p>
      )}
    </div>
  );
}
