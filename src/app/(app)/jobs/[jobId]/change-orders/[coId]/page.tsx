import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { orderState, snapshotOf } from "@/lib/change-orders/server";
import { formatDate, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";
import { TotalsPanel } from "../../estimate/totals-panel";
import { getJob } from "../../get-job";
import { DeleteOrderButton, OrderForm, RevokeOrderForm, SendForm } from "../order-forms";
import { CoLines } from "./co-lines";

export default async function ChangeOrderPage({ params }: PageProps<"/jobs/[jobId]/change-orders/[coId]">) {
  const { jobId, coId } = await params;
  const job = await getJob(jobId);
  const { orgId, role } = await requireCapability("sales.read");
  if (!isUuid(coId)) notFound();
  const t = await getTranslations("changeOrders");
  const locale = parseLocale(await getLocale());
  const supabase = await createServerSupabase();

  const found = await supabase.from("change_orders").select("*").eq("organization_id", orgId).eq("job_id", job.id).eq("id", coId).maybeSingle();
  if (found.error) throw new Error(`change order unavailable: ${found.error.message}`);
  if (!found.data) notFound();
  const order = found.data;

  const [lines, catalog, org, signature] = await Promise.all([
    supabase.from("change_order_lines").select("*").eq("organization_id", orgId).eq("change_order_id", order.id).order("sort_order").order("created_at"),
    supabase.from("catalog_items").select("id, name, cost_type, unit, unit_cost_cents, coverage_sqft_per_unit, active").eq("organization_id", orgId).order("name"),
    supabase.from("organizations").select("sales_tax_enabled, sales_tax_bp").eq("id", orgId).single(),
    supabase.from("signatures").select("signer_name, signed_at, decline_reason").eq("organization_id", orgId)
      .eq("document_type", "change_order").eq("document_id", order.id).limit(1),
  ]);
  if (lines.error) throw new Error(`lines unavailable: ${lines.error.message}`);
  if (catalog.error) throw new Error(`catalog unavailable: ${catalog.error.message}`);
  if (org.error) throw new Error(`company unavailable: ${org.error.message}`);
  if (signature.error) throw new Error(`signature unavailable: ${signature.error.message}`);

  const state = orderState(order);
  const isDraft = state === "draft";
  const manages = can(role, "sales.write");
  const snapshot = order.snapshot ? snapshotOf(order) : null;
  const signed = signature.data[0];

  return (
    <div className="flex flex-col gap-4">
      <Link href={`/jobs/${job.id}/change-orders`} className="w-fit text-sm underline">
        {t("back")}
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{order.number}</span>
        <Badge variant="secondary">{t(`statuses.${state}`)}</Badge>
        {snapshot && <span className="ml-auto font-medium tabular-nums">{formatUSD(snapshot.totals.totalCents, locale)}</span>}
      </div>
      <h2 className="text-lg font-semibold break-words">{order.title}</h2>
      {order.description && <p className="text-sm break-words whitespace-pre-line">{order.description}</p>}
      {snapshot && (
        <p className="text-sm text-muted-foreground">
          {t("dates", { issued: formatDate(snapshot.issuedOn, locale), valid: formatDate(snapshot.validUntil, locale) })}
        </p>
      )}
      {signed && (
        <p className="text-sm">
          {t(state === "declined" ? "declinedBy" : "signedBy", { name: signed.signer_name, date: formatDate(signed.signed_at, locale) })}
        </p>
      )}
      {signed?.decline_reason && <p className="text-sm break-words">{t("reason", { reason: signed.decline_reason })}</p>}
      {isDraft && manages && (
        <details>
          <summary className="w-fit cursor-pointer py-1 text-sm underline">{t("details")}</summary>
          <div className="pt-2">
            <OrderForm jobId={job.id} order={order} />
          </div>
        </details>
      )}
      <CoLines coId={order.id} number={order.number} lines={lines.data} catalog={catalog.data} readOnly={!isDraft || !manages} />
      {/* Same place for draft and sent, so the new link stays on screen after sending. */}
      {(isDraft || state === "open") &&
        (manages ? <SendForm id={order.id} sent={!isDraft} /> : <p className="text-sm text-muted-foreground">{t("errors.forbidden")}</p>)}
      <div className="flex flex-wrap items-start gap-3">
        {snapshot && (
          <Button asChild size="sm" variant="outline">
            <a href={`/api/documents/change-order/${order.id}/pdf`}>{t(state === "accepted" ? "downloadSigned" : "download")}</a>
          </Button>
        )}
        {manages && (state === "open" || state === "expired") && <RevokeOrderForm id={order.id} />}
        {manages && isDraft && <DeleteOrderButton id={order.id} number={order.number} />}
      </div>
      {isDraft && <TotalsPanel lines={lines.data} taxBp={org.data.sales_tax_enabled ? org.data.sales_tax_bp : null} title={t("totals")} />}
    </div>
  );
}
