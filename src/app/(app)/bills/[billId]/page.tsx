import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { listComplianceDocs } from "@/app/(app)/contacts/[id]/compliance/data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireCapability } from "@/lib/auth/active-org";
import { canManageCompany } from "@/lib/auth/members";
import { can } from "@/lib/auth/permissions";
import { getSignedUrl } from "@/lib/files/server";
import { formatDate, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { payBlockMessage } from "@/lib/payables/message";
import { payBlockDetail, poOverbilled } from "@/lib/payables/rules";
import { todayIn } from "@/lib/proposals/rules";
import { poTotals } from "@/lib/purchasing/rules";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";
import { RequestWaiverForm } from "../../jobs/[jobId]/waivers/waiver-forms";
import { ApproveBillForm, DeletePaymentButton, PaymentForm, RejectBillForm, VoidBillForm } from "../bill-forms";

export default async function BillPage({ params }: PageProps<"/bills/[billId]">) {
  const { orgId, role } = await requireCapability("bills.read");
  const { billId } = await params;
  if (!isUuid(billId)) notFound();
  const t = await getTranslations("bills");
  const methods = await getTranslations("invoices.methods");
  const costTypes = await getTranslations("catalog.costTypes");
  const locale = parseLocale(await getLocale());
  const usd = (cents: number) => formatUSD(cents, locale);
  const supabase = await createServerSupabase();
  const today = todayIn("America/New_York", new Date());

  const found = await supabase.from("bills")
    .select("*, contacts(id, name, type), jobs(name), cost_codes(code, name), files(storage_path)")
    .eq("organization_id", orgId).eq("id", billId).maybeSingle();
  if (found.error) throw new Error(`bill unavailable: ${found.error.message}`);
  if (!found.data?.contacts) notFound();
  const bill = found.data;
  const contact = found.data.contacts;

  const [payments, order, siblings] = await Promise.all([
    supabase.from("bill_payments").select("id, amount_cents, method, paid_on, reference")
      .eq("organization_id", orgId).eq("bill_id", bill.id).order("paid_on").order("created_at"),
    bill.purchase_order_id
      ? supabase.from("purchase_orders").select("id, number, purchase_order_lines(amount_cents)")
          .eq("organization_id", orgId).eq("id", bill.purchase_order_id).single()
      : null,
    bill.purchase_order_id
      ? supabase.from("bills").select("amount_cents").eq("organization_id", orgId).eq("purchase_order_id", bill.purchase_order_id)
          .not("status", "in", "(rejected,void)")
      : null,
  ]);
  if (payments.error) throw new Error(`payments unavailable: ${payments.error.message}`);
  if (order?.error) throw new Error(`purchase order unavailable: ${order.error.message}`);
  if (siblings?.error) throw new Error(`bills unavailable: ${siblings.error.message}`);
  const orderTotal = order ? poTotals(order.data.purchase_order_lines.map((l) => ({ amountCents: l.amount_cents }))).totalCents : 0;
  const billed = (siblings?.data ?? []).reduce((sum, b) => sum + b.amount_cents, 0);

  // Why a payment dated today would be refused. Without w9.manage only the yes or no is known.
  let blocked: { error: string; values?: Record<string, string> } | null = null;
  if (contact.type === "sub" && ["submitted", "approved", "partially_paid"].includes(bill.status)) {
    if (can(role, "w9.manage")) {
      const block = payBlockDetail(contact, await listComplianceDocs(orgId, role, contact.id), today);
      blocked = block && payBlockMessage(block, today, locale);
    } else {
      const payable = await supabase.rpc("sub_payable_on", { p_contact: contact.id, p_date: today });
      if (payable.error) throw new Error(`payment block unavailable: ${payable.error.message}`);
      if (!payable.data) blocked = { error: "notPayable" };
    }
  }
  const waivers = contact.type === "sub" && can(role, "waivers.incoming.read")
    ? await supabase.from("lien_waivers").select("bill_payment_id, form, status")
        .eq("organization_id", orgId).in("bill_payment_id", payments.data.map((p) => p.id)).neq("status", "void")
    : null;
  if (waivers?.error) throw new Error(`waivers unavailable: ${waivers.error.message}`);
  const waiverTexts = await getTranslations("waivers");
  const waiverOf = (paymentId: string) => waivers?.data?.find((w) => w.bill_payment_id === paymentId);
  const fileUrl = bill.files ? await getSignedUrl(bill.files.storage_path) : null;
  const approves = can(role, "bills.approve");
  const facts = [
    ["job", bill.jobs?.name],
    ["vendorRef", bill.vendor_ref],
    ["billDate", formatDate(bill.bill_date, locale)],
    ["dueOn", bill.due_on && formatDate(bill.due_on, locale)],
    ["costType", costTypes(bill.cost_type)],
    ["costCode", bill.cost_codes && `${bill.cost_codes.code} ${bill.cost_codes.name}`],
    ["paid", usd(bill.paid_cents)],
    ["balanceLabel", usd(bill.amount_cents - bill.paid_cents)],
  ] as const;

  return (
    <main className="flex w-full max-w-xl flex-col gap-4 p-4">
      <Link href="/bills" className="w-fit text-sm underline">
        {t("back")}
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary" data-testid="bill-status">{t(`statuses.${bill.status}`)}</Badge>
        {bill.source === "portal" && <Badge variant="outline">{t("fromPortal")}</Badge>}
        <span className="ml-auto text-xl font-semibold tabular-nums">{usd(bill.amount_cents)}</span>
      </div>
      <h1 className="text-2xl font-semibold break-words">
        <Link href={`/contacts/${contact.id}`} className="underline">{contact.name}</Link>
      </h1>
      {blocked && (
        <div role="note" data-testid="bill-pay-block" className="flex flex-col gap-1 rounded-lg border-2 border-destructive p-3">
          <p className="font-medium text-destructive">{t("blocked")}</p>
          <p className="text-sm">{t(`errors.${blocked.error}`, blocked.values)}</p>
          <Link href={`/contacts/${contact.id}`} className="w-fit text-sm underline">{t("openContact")}</Link>
        </div>
      )}
      <dl className="grid grid-cols-2 gap-2 text-sm">
        {facts.map(([key, value]) => (
          <div key={key} className="min-w-0">
            <dt className="text-muted-foreground">{t(key)}</dt>
            <dd className="break-words">{value || "—"}</dd>
          </div>
        ))}
      </dl>
      {order && (
        <Link href={`/jobs/${bill.job_id}/purchase-orders/${order.data.id}`} className="w-fit text-sm underline">
          {t("orderSummary", { number: order.data.number, total: usd(orderTotal), billed: usd(billed) })}
        </Link>
      )}
      {order && poOverbilled(orderTotal, billed) && <p className="text-sm text-destructive">{t("poOverbilled")}</p>}
      {fileUrl && (
        <Button asChild size="sm" variant="outline" className="self-start">
          <a href={fileUrl} target="_blank" rel="noreferrer">{t("file")}</a>
        </Button>
      )}
      {bill.rejection_reason && <p className="text-sm break-words">{bill.rejection_reason}</p>}
      <div className="flex flex-wrap items-start gap-3">
        {approves && bill.status === "submitted" && <ApproveBillForm id={bill.id} />}
        {approves && ["submitted", "approved", "rejected"].includes(bill.status) && <VoidBillForm id={bill.id} />}
        {approves && bill.status === "submitted" && <RejectBillForm id={bill.id} />}
      </div>
      {can(role, "bills.pay") && (bill.status === "approved" || bill.status === "partially_paid") && (
        <PaymentForm billId={bill.id} balanceCents={bill.amount_cents - bill.paid_cents} today={today} />
      )}
      {payments.data.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-medium">{t("payments")}</h2>
          <ul data-testid="bill-payments" className="flex flex-col gap-2">
            {payments.data.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2 rounded-lg border p-3 text-sm">
                <span>{[formatDate(p.paid_on, locale), methods(p.method), p.reference].filter(Boolean).join(" · ")}</span>
                <span className="font-medium tabular-nums">{usd(p.amount_cents)}</span>
                {waivers && (
                  <div data-testid="payment-waiver" className="w-full">
                    {waiverOf(p.id) ? (
                      <Link href={`/jobs/${bill.job_id}/waivers`} className="underline">
                        {waiverTexts("onPayment", {
                          form: waiverTexts(`forms.${waiverOf(p.id)!.form}`),
                          status: waiverTexts(`statuses.${waiverOf(p.id)!.status}`),
                        })}
                      </Link>
                    ) : (
                      can(role, "waivers.incoming.manage") && <RequestWaiverForm billPaymentId={p.id} />
                    )}
                  </div>
                )}
                {canManageCompany(role) && <DeletePaymentButton id={p.id} />}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
