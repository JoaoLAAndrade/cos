import { useLocale, useTranslations } from "next-intl";
import { estimateTotals } from "@/lib/estimating/calc";
import { COST_GROUPS, costGroups } from "@/lib/estimating/line";
import { formatUSD } from "@/lib/format";
import type { AppLocale } from "@/lib/locale";
import { bpToPercent } from "@/lib/settings/org";
import type { Line } from "./line-row";

/** Stays at the bottom of the screen, just above the phone's navigation bar. */
export function TotalsPanel({ lines, taxBp, title }: { lines: Line[]; taxBp: number | null; title?: string }) {
  const t = useTranslations("estimates.totals");
  const g = useTranslations("estimates.groups");
  const locale = useLocale() as AppLocale;
  const money = (cents: number) => formatUSD(cents, locale);
  const totals = estimateTotals(
    lines.map((line) => ({ costCents: line.cost_cents, priceCents: line.price_cents, taxable: line.taxable })),
    taxBp,
  );
  const groups = costGroups(lines);

  const small = [
    ["cost", money(totals.costCents)],
    ["price", money(totals.priceCents)],
    ["profit", money(totals.grossProfitCents)],
    ["margin", `${bpToPercent(totals.marginBp)}%`],
  ] as const;

  return (
    <section
      data-testid="totals"
      aria-label={title ?? t("title")}
      className="sticky bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-10 flex flex-col gap-2 rounded-lg border bg-background p-3 shadow-lg md:bottom-2"
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium">{t("total")}</span>
        <span data-testid="total-total" className="text-2xl font-semibold tabular-nums">
          {money(totals.totalCents)}
        </span>
      </div>
      <dl className="grid grid-cols-4 gap-1 text-xs tabular-nums">
        {small.map(([key, value]) => (
          <div key={key} className="min-w-0">
            <dt className="text-muted-foreground">{t(key)}</dt>
            <dd data-testid={`total-${key}`} className="font-medium break-words">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <details className="text-sm">
        <summary className="cursor-pointer text-xs underline">{t("breakdown")}</summary>
        <ul className="flex flex-col gap-1 pt-2 tabular-nums">
          {COST_GROUPS.map((group) => (
            <li key={group} className="flex flex-wrap justify-between gap-x-3">
              <span>{g(group)}</span>
              <span>{t("groupLine", { cost: money(groups[group].costCents), price: money(groups[group].priceCents) })}</span>
            </li>
          ))}
          {taxBp !== null && (
            <li className="flex justify-between gap-3">
              <span>
                {t("tax")} ({bpToPercent(taxBp)}%)
              </span>
              <span data-testid="total-tax">{money(totals.taxCents)}</span>
            </li>
          )}
        </ul>
      </details>
    </section>
  );
}
