import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getJob } from "../get-job";
import { JOB_TABS } from "../tabs";

export default async function JobTabPage({ params }: PageProps<"/jobs/[jobId]/[tab]">) {
  const { jobId, tab } = await params;
  await getJob(jobId);
  if (!JOB_TABS.some(({ slug }) => slug === tab)) notFound();
  const t = await getTranslations("nav");
  return <p className="text-muted-foreground">{t("comingSoon")}</p>;
}
