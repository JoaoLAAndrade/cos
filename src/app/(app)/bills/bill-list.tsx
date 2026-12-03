import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { billMatches, type BillStatus } from "@/lib/payables/rules";

export const LIST_COLUMNS = "id, vendor_ref, status, due_on, amount_cents, paid_cents, source, contacts(name), jobs(name)";

type Row = {
  id: string;
  vendor_ref: string | null;
  status: BillStatus;
  due_on: string | null;
  amount_cents: number;
  paid_cents: number;
  source: "internal" | "portal";
  contacts: { name: string } | null;
  jobs: { name: string } | null;
};

export async function BillList({ bills, today }: { bills: Row[]; today: string }) {
  const t = await getTranslations("bills");
  const locale = parseLocale(await getLocale());
  if (bills.length === 0) return <p className="text-muted-foreground">{t("none")}</p>;
  return (
    <ul data-testid="bill-list" className="flex flex-col gap-3">
      {bills.map((bill) => {
        const late = billMatches({ status: bill.status, dueOn: bill.due_on }, "overdue", today);
        return (
          <li key={bill.id}>
            <Link href={`/bills/${bill.id}`} className="flex flex-col gap-1 rounded-lg border p-3 hover:bg-muted">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 font-medium break-words">{bill.contacts?.name}</span>
                <span className="font-medium tabular-nums">{formatUSD(bill.amount_cents, locale)}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2 text-sm">
                <Badge variant="secondary">{t(`statuses.${bill.status}`)}</Badge>
                {bill.source === "portal" && <Badge variant="outline">{t("fromPortal")}</Badge>}
                {bill.due_on && (
                  <span className={late ? "font-medium text-destructive" : "text-muted-foreground"}>
                    {t(late ? "overdueSince" : "due", { date: formatDate(bill.due_on, locale) })}
                  </span>
                )}
                {bill.status === "partially_paid" && (
                  <span className="text-muted-foreground">{t("balance", { amount: formatUSD(bill.amount_cents - bill.paid_cents, locale) })}</span>
                )}
              </span>
              <span className="text-sm break-words text-muted-foreground">{[bill.jobs?.name, bill.vendor_ref].filter(Boolean).join(" · ")}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
