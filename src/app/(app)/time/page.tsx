import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { ClockPanel } from "./clock-panel";

export default async function TimePage() {
  const { orgId, userId, role } = await requireCapability("time.own");
  const t = await getTranslations("time");

  return (
    <main className="flex w-full max-w-md flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <ClockPanel orgId={orgId} userId={userId} />
      {can(role, "time.readAll") && (
        <Link href="/time/report" className="underline">
          {t("report")}
        </Link>
      )}
    </main>
  );
}
