import { getLocale, getTranslations } from "next-intl/server";
import { groupByCostCode } from "@/lib/budget/group";
import { formatQty, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import type { createServerSupabase } from "@/lib/supabase/server";

type Props = { supabase: Awaited<ReturnType<typeof createServerSupabase>>; orgId: string; jobId: string };

/** The budget without the sell side: the database function never returns a price. */
export async function CostBudget({ supabase, orgId, jobId }: Props) {
  const t = await getTranslations("jobs.budget");
  const locale = parseLocale(await getLocale());
  const usd = (cents: number) => formatUSD(cents, locale);
  const [lines, codes] = await Promise.all([
    supabase.rpc("job_cost_budget", { p_job: jobId }),
    supabase.from("cost_codes").select("id, code, name").eq("organization_id", orgId),
  ]);
  if (lines.error) throw new Error(`budget cost unavailable: ${lines.error.message}`);
  if (codes.error) throw new Error(`cost codes unavailable: ${codes.error.message}`);
  if (lines.data.length === 0) return <p className="text-muted-foreground">{t("none")}</p>;

  return (
    <div className="flex flex-col gap-4 tabular-nums">
      <p className="flex justify-between gap-3 rounded-lg border p-3 text-lg font-semibold">
        <span>{t("cost")}</span>
        <span data-testid="budget-cost">{usd(lines.data.reduce((total, line) => total + line.cost_cents, 0))}</span>
      </p>
      {groupByCostCode(lines.data.map((line) => ({ ...line, price_cents: 0 })), codes.data).map((group) => {
        const name = group.code ? `${group.code.code} ${group.code.name}` : t("noCode");
        return (
          <section key={group.code?.id ?? ""} aria-label={name} className="flex flex-col gap-2 rounded-lg border p-3">
            <h2 className="flex justify-between gap-3 rounded-md bg-muted px-2 py-1 font-medium">
              <span className="min-w-0 break-words">{name}</span>
              <span>{usd(group.costCents)}</span>
            </h2>
            <ul className="divide-y">
              {group.lines.map((line) => (
                <li key={line.budget_line_id} aria-label={line.description} className="flex flex-col gap-1 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 break-words">{line.description}</span>
                    <span className="font-medium">{usd(line.cost_cents)}</span>
                  </div>
                  <span className="text-sm text-muted-foreground">{formatQty(line.qty, line.unit, locale)}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
