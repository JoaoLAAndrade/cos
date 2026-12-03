import { getTranslations } from "next-intl/server";
import { BillForm } from "@/app/(app)/bills/bill-forms";
import { BillList, LIST_COLUMNS } from "@/app/(app)/bills/bill-list";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { todayIn } from "@/lib/proposals/rules";
import { poBalance, poTotals } from "@/lib/purchasing/rules";
import { createServerSupabase } from "@/lib/supabase/server";
import { getJob } from "../get-job";

export default async function JobBillsPage({ params }: PageProps<"/jobs/[jobId]/bills">) {
  const job = await getJob((await params).jobId);
  const { orgId, role } = await requireCapability("bills.read");
  const t = await getTranslations("bills");
  const supabase = await createServerSupabase();
  const today = todayIn("America/New_York", new Date());

  const [bills, vendors, orders, codes] = await Promise.all([
    supabase.from("bills").select(`${LIST_COLUMNS}, purchase_order_id`).eq("organization_id", orgId).eq("job_id", job.id)
      .order("bill_date", { ascending: false }).order("created_at", { ascending: false }).order("id"),
    supabase.from("contacts").select("id, name, type").eq("organization_id", orgId).in("type", ["sub", "vendor"]).order("name"),
    supabase.from("purchase_orders").select("id, number, contact_id, purchase_order_lines(amount_cents)")
      .eq("organization_id", orgId).eq("job_id", job.id).in("status", ["sent", "accepted", "closed"]).order("created_at"),
    supabase.from("cost_codes").select("id, code, name").eq("organization_id", orgId).order("code"),
  ]);
  if (bills.error) throw new Error(`bills unavailable: ${bills.error.message}`);
  if (vendors.error) throw new Error(`contacts unavailable: ${vendors.error.message}`);
  if (orders.error) throw new Error(`purchase orders unavailable: ${orders.error.message}`);
  if (codes.error) throw new Error(`cost codes unavailable: ${codes.error.message}`);

  const live = bills.data.filter((b) => b.status !== "rejected" && b.status !== "void");
  const choices = orders.data.map((o) => ({
    id: o.id,
    contactId: o.contact_id,
    number: o.number,
    balanceCents: poBalance(
      poTotals(o.purchase_order_lines.map((l) => ({ amountCents: l.amount_cents }))).totalCents,
      live.filter((b) => b.purchase_order_id === o.id).reduce((sum, b) => sum + b.amount_cents, 0),
    ),
  }));

  return (
    <div className="flex flex-col gap-4">
      {can(role, "bills.write") &&
        (vendors.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noVendors")}</p>
        ) : (
          <BillForm orgId={orgId} jobId={job.id} today={today} vendors={vendors.data} orders={choices} costCodes={codes.data} />
        ))}
      <BillList bills={bills.data} today={today} />
    </div>
  );
}
