import { CircleCheck, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { Alert } from "@/lib/dashboard/data";
import { formatDate, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { Block, EmptyState } from "./parts";

export async function AlertsBlock({ alerts }: { alerts: Alert[] }) {
  const t = await getTranslations("dashboard.alerts");
  const locale = parseLocale(await getLocale());

  return (
    <Block title={t("title")} icon={TriangleAlert} testId="dashboard-alerts">
      {alerts.length === 0 && <EmptyState icon={CircleCheck} text={t("none")} />}
      <ul className="grid gap-3 empty:hidden lg:grid-cols-2">
        {alerts.map(({ kind, entries }) => (
          <li key={kind} aria-label={t(kind)} className="flex min-w-0 flex-col gap-1 rounded-lg border-l-4 border-warning bg-warning-muted p-3">
            <span className="font-semibold text-warning">
              {t(kind)} ({entries.length})
            </span>
            <ul className="flex flex-col">
              {entries.map((entry) => (
                <li key={entry.id}>
                  <Link href={entry.href} className="flex min-h-9 items-center text-sm break-words underline underline-offset-4">
                    {[entry.label, entry.cents !== undefined && formatUSD(entry.cents, locale), entry.since && t("since", { date: formatDate(entry.since, locale) })]
                      .filter(Boolean)
                      .join(" · ")}
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </Block>
  );
}
