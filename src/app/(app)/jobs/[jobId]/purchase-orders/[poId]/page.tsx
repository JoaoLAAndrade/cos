import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { formatDate, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { poTotals } from "@/lib/purchasing/rules";
import { snapshotOf } from "@/lib/purchasing/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";
import { getJob } from "../../get-job";
import { BudgetPicker, PoForm, PoLines, SendPoForm, VoidPoForm } from "../po-forms";

export default async function PurchaseOrderPage({ params }: PageProps<"/jobs/[jobId]/purchase-orders/[poId]">) {
  const { jobId, poId } = await params;
  const job = await getJob(jobId);
  const { orgId, role } = await requireCapability("po.read");
  if (!isUuid(poId)) notFound();
  const t = await getTranslations("purchasing");
  const locale = parseLocale(await getLocale());
  const supabase = await createServerSupabase();

  const found = await supabase.from("purchase_orders").select("*, contacts(name)")
    .eq("organization_id", orgId).eq("job_id", job.id).eq("id", poId).maybeSingle();
  if (found.error) throw new Error(`purchase order unavailable: ${found.error.message}`);
  if (!found.data) notFound();
  const order = found.data;
  const writes = can(role, "po.write");
  const edits = writes && order.status === "draft";

  const [lines, vendors, budget, signature] = await Promise.all([
    supabase.from("purchase_order_lines").select("*").eq("organization_id", orgId).eq("purchase_order_id", order.id)
      .order("sort_order").order("created_at").order("id"),
    edits ? supabase.from("contacts").select("id, name, type").eq("organization_id", orgId).in("type", ["sub", "vendor"]).order("name") : null,
    edits ? supabase.rpc("job_cost_budget", { p_job: job.id }) : null,
    supabase.from("signatures").select("signer_name, signed_at, decline_reason").eq("organization_id", orgId)
      .eq("document_type", "purchase_order").eq("document_id", order.id).limit(1),
  ]);
  if (lines.error) throw new Error(`lines unavailable: ${lines.error.message}`);
  if (vendors?.error) throw new Error(`contacts unavailable: ${vendors.error.message}`);
  if (budget?.error) throw new Error(`budget cost unavailable: ${budget.error.message}`);
  if (signature.error) throw new Error(`signature unavailable: ${signature.error.message}`);

  const snapshot = order.snapshot ? snapshotOf(order) : null;
  const total = snapshot?.totalCents ?? poTotals(lines.data.map((l) => ({ amountCents: l.amount_cents }))).totalCents;
  const used = new Set(lines.data.map((l) => l.budget_line_id));
  // A budget line already on this order is not offered again.
  const choices = (budget?.data ?? [])
    .filter((l) => !used.has(l.budget_line_id))
    .map((l) => ({ id: l.budget_line_id, description: l.description, qty: l.qty, unit: l.unit, costCents: l.cost_cents }));
  const signed = signature.data[0];

  return (
    <div className="flex flex-col gap-4">
      <Link href={`/jobs/${job.id}/purchase-orders`} className="w-fit text-sm underline">
        {t("back")}
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{order.number}</span>
        <Badge variant="secondary" data-testid="po-status">{t(`statuses.${order.status}`)}</Badge>
        <span data-testid="po-total" className="ml-auto font-medium tabular-nums">{formatUSD(total, locale)}</span>
      </div>
      <h2 className="text-lg font-semibold break-words">{snapshot?.vendor.name ?? order.contacts?.name}</h2>
      <p className="text-sm text-muted-foreground">{t(`kinds.${order.kind}`)}</p>
      {order.scope && <p className="text-sm break-words whitespace-pre-line">{order.scope}</p>}
      {order.issued_on && <p className="text-sm text-muted-foreground">{t("issued", { date: formatDate(order.issued_on, locale) })}</p>}
      {signed && (
        <p className="text-sm">
          {t(order.accepted_at ? "acceptedBy" : "declinedBy", { name: signed.signer_name, date: formatDate(signed.signed_at, locale) })}
        </p>
      )}
      {signed?.decline_reason && <p className="text-sm break-words">{t("reason", { reason: signed.decline_reason })}</p>}
      {edits && (
        <details>
          <summary className="w-fit cursor-pointer py-1 text-sm underline">{t("details")}</summary>
          <div className="pt-2">
            <PoForm jobId={job.id} order={order} vendors={vendors?.data ?? []} />
          </div>
        </details>
      )}
      <PoLines poId={order.id} lines={lines.data} readOnly={!edits} />
      {edits && choices.length > 0 && <BudgetPicker poId={order.id} choices={choices} />}
      <div className="flex flex-wrap items-start gap-3">
        {edits && <SendPoForm id={order.id} />}
        {snapshot && (
          <Button asChild size="sm" variant="outline">
            <a href={`/api/documents/purchase-order/${order.id}/pdf`}>{t("download")}</a>
          </Button>
        )}
        {writes && order.status !== "void" && order.status !== "closed" && <VoidPoForm id={order.id} />}
      </div>
    </div>
  );
}
