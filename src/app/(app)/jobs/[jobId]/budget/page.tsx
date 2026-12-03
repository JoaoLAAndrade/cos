import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { groupByCostCode } from "@/lib/budget/group";
import { formatQty, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { createServerSupabase } from "@/lib/supabase/server";
import { getJob } from "../get-job";
import { CostBudget } from "./cost-budget";
import { NoteForm } from "./note-form";

export default async function BudgetPage({ params }: PageProps<"/jobs/[jobId]/budget">) {
  const job = await getJob((await params).jobId);
  const { orgId, role } = await requireCapability("costing.cost");
  const t = await getTranslations("jobs.budget");
  const locale = parseLocale(await getLocale());
  const usd = (cents: number) => formatUSD(cents, locale);
  const supabase = await createServerSupabase();
  if (!can(role, "sales.read")) return <CostBudget supabase={supabase} orgId={orgId} jobId={job.id} />;

  const budget = await supabase.from("budgets").select("id").eq("organization_id", orgId).eq("job_id", job.id).maybeSingle();
  if (budget.error) throw new Error(`budget unavailable: ${budget.error.message}`);
  if (!budget.data) return <p className="text-muted-foreground">{t("none")}</p>;

  const [totals, lines, codes, orders] = await Promise.all([
    supabase.from("job_contract_totals").select("*").eq("organization_id", orgId).eq("job_id", job.id).single(),
    supabase.from("budget_lines").select("*").eq("organization_id", orgId).eq("budget_id", budget.data.id).order("created_at").order("id"),
    supabase.from("cost_codes").select("id, code, name").eq("organization_id", orgId),
    supabase.from("change_orders").select("id, number").eq("organization_id", orgId).eq("job_id", job.id),
  ]);
  if (totals.error) throw new Error(`contract totals unavailable: ${totals.error.message}`);
  if (lines.error) throw new Error(`budget lines unavailable: ${lines.error.message}`);
  if (codes.error) throw new Error(`cost codes unavailable: ${codes.error.message}`);
  if (orders.error) throw new Error(`change orders unavailable: ${orders.error.message}`);

  const contract = [
    ["contract-original", t("original"), totals.data.original_cents],
    ["contract-changes", t("changes"), totals.data.change_orders_cents],
    ["contract-revised", t("revised"), totals.data.revised_cents],
  ] as const;
  const sum = (key: "cost_cents" | "price_cents") => lines.data.reduce((total, line) => total + line[key], 0);

  return (
    <div className="flex flex-col gap-4">
      <dl className="flex flex-col gap-1 rounded-lg border p-3 tabular-nums">
        {contract.map(([id, label, cents]) => (
          <div key={id} className="flex justify-between gap-3 last:text-lg last:font-semibold">
            <dt>{label}</dt>
            <dd data-testid={id}>{usd(cents ?? 0)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 border-t pt-1 text-sm text-muted-foreground">
          <dt>{t("cost")}</dt>
          <dd>{usd(sum("cost_cents"))}</dd>
        </div>
        <div className="flex justify-between gap-3 text-sm text-muted-foreground">
          <dt>{t("price")}</dt>
          <dd>{usd(sum("price_cents"))}</dd>
        </div>
      </dl>
      {groupByCostCode(lines.data, codes.data).map((group) => {
        const name = group.code ? `${group.code.code} ${group.code.name}` : t("noCode");
        return (
          <section key={group.code?.id ?? ""} aria-label={name} className="flex flex-col gap-2 rounded-lg border p-3">
            <header className="flex flex-col gap-1 rounded-md bg-muted px-2 py-1">
              <h2 className="font-medium break-words">{name}</h2>
              <p className="flex flex-wrap justify-between gap-x-3 text-sm tabular-nums">
                <span>
                  {t("cost")}: <span data-testid="group-cost">{usd(group.costCents)}</span>
                </span>
                <span>
                  {t("price")}: <span data-testid="group-price">{usd(group.priceCents)}</span>
                </span>
              </p>
            </header>
            <ul className="divide-y">
              {group.lines.map((line) => {
                const order = orders.data.find(({ id }) => id === line.change_order_id);
                return (
                  <li
                    key={line.id}
                    aria-label={line.description}
                    data-change-order={line.change_order_id ? "true" : undefined}
                    className="flex flex-col gap-1 py-3 data-change-order:border-l-4 data-change-order:border-l-primary data-change-order:pl-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0 break-words">{line.description}</span>
                      <span className="font-medium tabular-nums">{usd(line.price_cents)}</span>
                    </div>
                    <div className="flex flex-wrap justify-between gap-x-3 text-sm text-muted-foreground tabular-nums">
                      <span>{formatQty(line.qty, line.unit, locale)}</span>
                      <span>
                        {t("cost")}: {usd(line.cost_cents)}
                      </span>
                    </div>
                    {order && <Badge className="w-fit">{t("changeOrder", { number: order.number })}</Badge>}
                    {line.notes && (
                      <p data-testid="budget-note" className="text-sm break-words whitespace-pre-line">
                        {line.notes}
                      </p>
                    )}
                    {can(role, "sales.write") && <NoteForm lineId={line.id} notes={line.notes} />}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
