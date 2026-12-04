import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { Alert } from "@/lib/dashboard/data";
import { formatDate, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { Block } from "./parts";

export async function AlertsBlock({ alerts }: { alerts: Alert[] }) {
  const t = await getTranslations("dashboard.alerts");
  const locale = parseLocale(await getLocale());

  return (
    <Block title={t("title")} testId="dashboard-alerts">
      {alerts.length === 0 && <p className="text-sm text-muted-foreground">{t("none")}</p>}
      <ul className="flex flex-col gap-2">
        {alerts.map(({ kind, entries }) => (
          <li key={kind} aria-label={t(kind)} className="flex flex-col gap-1 rounded-lg border border-amber-500 p-3">
            <span className="font-medium">
              {t(kind)} ({entries.length})
            </span>
            <ul className="flex flex-col">
              {entries.map((entry) => (
                <li key={entry.id}>
                  <Link href={entry.href} className="block py-1 text-sm break-words underline">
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
