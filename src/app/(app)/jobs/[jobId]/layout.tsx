import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getMembership } from "@/lib/auth/active-org";
import { getJob } from "./get-job";
import { JobTabs } from "./job-tabs";

export default async function JobLayout({ children, params }: LayoutProps<"/jobs/[jobId]">) {
  const job = await getJob((await params).jobId);
  const { role } = await getMembership();
  const t = await getTranslations("jobs");

  return (
    <main className="flex w-full max-w-4xl flex-col gap-4 p-4">
      <Link href="/jobs" className="text-sm underline">
        {t("back")}
      </Link>
      <h1 className="text-2xl font-semibold break-words">{job.name}</h1>
      <JobTabs jobId={job.id} role={role} />
      {children}
    </main>
  );
}
