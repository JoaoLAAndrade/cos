import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { poTotals } from "@/lib/purchasing/rules";
import { createServerSupabase } from "@/lib/supabase/server";
import { getJob } from "../get-job";
import { PoForm } from "./po-forms";

export default async function PurchaseOrdersPage({ params }: PageProps<"/jobs/[jobId]/purchase-orders">) {
  const job = await getJob((await params).jobId);
  const { orgId, role } = await requireCapability("po.read");
  const t = await getTranslations("purchasing");
  const locale = parseLocale(await getLocale());
  const supabase = await createServerSupabase();

  const [orders, vendors] = await Promise.all([
    supabase.from("purchase_orders").select("id, number, kind, status, contacts(name), purchase_order_lines(amount_cents)")
      .eq("organization_id", orgId).eq("job_id", job.id).order("created_at", { ascending: false }),
    supabase.from("contacts").select("id, name, type").eq("organization_id", orgId).in("type", ["sub", "vendor"]).order("name"),
  ]);
  if (orders.error) throw new Error(`purchase orders unavailable: ${orders.error.message}`);
  if (vendors.error) throw new Error(`contacts unavailable: ${vendors.error.message}`);

  return (
    <div className="flex flex-col gap-4">
      {can(role, "po.write") && (
        <section className="flex flex-col gap-3 rounded-lg border p-3">
          <h2 className="font-medium">{t("new")}</h2>
          {vendors.data.length === 0 ? <p className="text-sm text-muted-foreground">{t("noVendors")}</p> : <PoForm jobId={job.id} vendors={vendors.data} />}
        </section>
      )}
      {orders.data.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
      <ul className="flex flex-col gap-3">
        {orders.data.map((order) => (
          <li key={order.id} aria-label={order.number}>
            <Link href={`/jobs/${job.id}/purchase-orders/${order.id}`} className="flex flex-col gap-1 rounded-lg border p-3 hover:bg-muted">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{order.number}</span>
                <Badge variant="secondary">{t(`statuses.${order.status}`)}</Badge>
                <span className="font-medium tabular-nums">
                  {formatUSD(poTotals(order.purchase_order_lines.map((l) => ({ amountCents: l.amount_cents }))).totalCents, locale)}
                </span>
              </span>
              <span className="break-words">{order.contacts?.name}</span>
              <span className="text-sm text-muted-foreground">{t(`kinds.${order.kind}`)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
