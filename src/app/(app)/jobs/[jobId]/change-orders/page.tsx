import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { orderState, snapshotOf } from "@/lib/change-orders/server";
import { estimateTotals } from "@/lib/estimating/calc";
import { formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { createServerSupabase } from "@/lib/supabase/server";
import { getJob } from "../get-job";
import { OrderForm } from "./order-forms";

export default async function ChangeOrdersPage({ params }: PageProps<"/jobs/[jobId]/change-orders">) {
  const job = await getJob((await params).jobId);
  const { orgId, role } = await requireCapability("sales.read");
  const t = await getTranslations("changeOrders");
  const locale = parseLocale(await getLocale());
  const supabase = await createServerSupabase();

  const [orders, budget, org] = await Promise.all([
    supabase.from("change_orders").select("*, change_order_lines(cost_cents, price_cents, taxable)")
      .eq("organization_id", orgId).eq("job_id", job.id).order("created_at", { ascending: false }),
    supabase.from("budgets").select("id").eq("organization_id", orgId).eq("job_id", job.id).limit(1),
    supabase.from("organizations").select("sales_tax_enabled, sales_tax_bp").eq("id", orgId).single(),
  ]);
  if (orders.error) throw new Error(`change orders unavailable: ${orders.error.message}`);
  if (budget.error) throw new Error(`budget unavailable: ${budget.error.message}`);
  if (org.error) throw new Error(`company unavailable: ${org.error.message}`);

  const sold = budget.data.length > 0 && (job.status === "sold" || job.status === "in_progress");
  const taxBp = org.data.sales_tax_enabled ? org.data.sales_tax_bp : null;

  return (
    <div className="flex flex-col gap-4">
      {sold && can(role, "sales.write") && (
        <section className="flex flex-col gap-3 rounded-lg border p-3">
          <h2 className="font-medium">{t("new")}</h2>
          <OrderForm jobId={job.id} />
        </section>
      )}
      {!sold && <p className="text-muted-foreground">{t("needSale")}</p>}
      {sold && orders.data.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
      <ul className="flex flex-col gap-3">
        {orders.data.map((order) => {
          // What was sent is shown as sent; a draft follows its lines.
          const total = order.snapshot
            ? snapshotOf(order).totals.totalCents
            : estimateTotals(
                order.change_order_lines.map((l) => ({ costCents: l.cost_cents, priceCents: l.price_cents, taxable: l.taxable })),
                taxBp,
              ).totalCents;
          return (
            <li key={order.id} aria-label={order.number}>
              <Link href={`/jobs/${job.id}/change-orders/${order.id}`} className="flex flex-col gap-1 rounded-lg border p-3 hover:bg-muted">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{order.number}</span>
                  <Badge variant="secondary">{t(`statuses.${orderState(order)}`)}</Badge>
                  <span className="font-medium tabular-nums">{formatUSD(total, locale)}</span>
                </span>
                <span className="break-words">{order.title}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
