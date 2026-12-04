import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { cn } from "cn";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { BILL_FILTERS, billMatches, FILTER_STATUSES } from "@/lib/payables/rules";
import { todayIn } from "@/lib/proposals/rules";
import { createServerSupabase } from "@/lib/supabase/server";
import { BillList, LIST_COLUMNS } from "./bill-list";

export default async function BillsPage({ searchParams }: PageProps<"/bills">) {
  const { orgId, role } = await requireCapability("bills.read");
  const asked = (await searchParams).filter;
  const filter = BILL_FILTERS.find((f) => f === asked) ?? "open";
  const t = await getTranslations("bills");
  const tr = await getTranslations("reports");
  const supabase = await createServerSupabase();
  const today = todayIn("America/New_York", new Date());

  let query = supabase.from("bills").select(LIST_COLUMNS).eq("organization_id", orgId);
  const statuses = FILTER_STATUSES[filter];
  if (statuses) query = query.in("status", statuses);
  // Open bills by what is due first; history by what is newest.
  const history = filter === "paid" || filter === "all";
  const { data, error } = await query.order(history ? "bill_date" : "due_on", { ascending: !history }).order("created_at").order("id");
  if (error) throw new Error(`bills unavailable: ${error.message}`);

  return (
    <main className="flex w-full max-w-2xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {can(role, "report1099.read") && (
        <Link href="/reports/1099" className="text-sm underline md:hidden">
          {tr("title")}
        </Link>
      )}
      <nav aria-label={t("filter")} className="flex flex-wrap gap-1">
        {BILL_FILTERS.map((f) => (
          <Link
            key={f}
            href={f === "open" ? "/bills" : `/bills?filter=${f}`}
            aria-current={f === filter ? "page" : undefined}
            className={cn("rounded-lg border px-3 py-1.5 text-sm", f === filter ? "bg-muted font-medium" : "text-muted-foreground")}
          >
            {t(`filters.${f}`)}
          </Link>
        ))}
      </nav>
      <p className="text-sm text-muted-foreground">{t("newHint")}</p>
      <BillList bills={data.filter((b) => billMatches({ status: b.status, dueOn: b.due_on }, filter, today))} today={today} />
    </main>
  );
}
