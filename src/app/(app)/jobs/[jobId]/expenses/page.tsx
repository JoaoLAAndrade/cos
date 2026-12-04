import { getLocale, getTranslations } from "next-intl/server";
import { requireCapability } from "@/lib/auth/active-org";
import { canManageCompany } from "@/lib/auth/members";
import { can } from "@/lib/auth/permissions";
import { getSignedUrl } from "@/lib/files/server";
import { formatDate, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { todayIn } from "@/lib/proposals/rules";
import { createServerSupabase } from "@/lib/supabase/server";
import { getJob } from "../get-job";
import { DeleteExpenseForm, EditExpense, ExpenseForm } from "./expense-form";

export default async function ExpensesPage({ params }: PageProps<"/jobs/[jobId]/expenses">) {
  const job = await getJob((await params).jobId);
  const { orgId, role } = await requireCapability("expenses.read");
  const t = await getTranslations("expenses");
  const types = await getTranslations("catalog.costTypes");
  const locale = parseLocale(await getLocale());
  const supabase = await createServerSupabase();

  const [org, expenses, vendors, codes, files] = await Promise.all([
    supabase.from("organizations").select("timezone").eq("id", orgId).single(),
    supabase.from("job_expenses").select("*").eq("organization_id", orgId).eq("job_id", job.id)
      .order("spent_on", { ascending: false }).order("created_at", { ascending: false }),
    supabase.from("contacts").select("id, name, type").eq("organization_id", orgId).order("name"),
    supabase.from("cost_codes").select("id, code, name").eq("organization_id", orgId).order("code"),
    supabase.from("files").select("id, storage_path, mime_type").eq("organization_id", orgId).eq("job_id", job.id),
  ]);
  if (org.error) throw new Error(`organization unavailable: ${org.error.message}`);
  if (expenses.error) throw new Error(`expenses unavailable: ${expenses.error.message}`);
  if (vendors.error) throw new Error(`vendors unavailable: ${vendors.error.message}`);
  if (codes.error) throw new Error(`cost codes unavailable: ${codes.error.message}`);
  if (files.error) throw new Error(`files unavailable: ${files.error.message}`);

  const rows = await Promise.all(
    expenses.data.map(async (expense) => {
      const file = files.data.find(({ id }) => id === expense.receipt_file_id);
      // A missing object must not take the whole list down.
      const url = file ? await getSignedUrl(file.storage_path).catch(() => null) : null;
      return { expense, receipt: url ? { url, image: file!.mime_type.startsWith("image/") } : null };
    }),
  );
  const total = expenses.data.reduce((sum, expense) => sum + expense.amount_cents, 0);

  const writes = can(role, "expenses.write");
  const suppliers = vendors.data.filter(({ type }) => type === "vendor" || type === "sub");
  const form = { orgId, jobId: job.id, today: todayIn(org.data.timezone, new Date()), costCodes: codes.data };

  return (
    <div className="flex flex-col gap-4">
      {writes && <ExpenseForm {...form} vendors={suppliers} />}
      {rows.length === 0 ? (
        <p className="text-muted-foreground">{t("none")}</p>
      ) : (
        <p className="flex justify-between gap-3 rounded-lg border p-3 font-semibold">
          <span>{t("total")}</span>
          <span data-testid="expenses-total" className="tabular-nums">{formatUSD(total, locale)}</span>
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {rows.map(({ expense, receipt }) => {
          const vendor = vendors.data.find(({ id }) => id === expense.vendor_id);
          const code = codes.data.find(({ id }) => id === expense.cost_code_id);
          return (
            <li key={expense.id} aria-label={expense.description} className="flex gap-3 rounded-lg border p-3">
              {receipt && (
                <a href={receipt.url} target="_blank" rel="noreferrer" className="shrink-0">
                  {receipt.image ? (
                    // A short-lived signed address: the image optimizer would cache a private photo.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={receipt.url} alt={t("receipt")} className="size-16 rounded-md border object-cover" />
                  ) : (
                    <span className="flex size-16 items-center justify-center rounded-md border text-sm underline">PDF</span>
                  )}
                </a>
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 font-medium break-words">{expense.description}</span>
                  <span className="font-medium tabular-nums">{formatUSD(expense.amount_cents, locale)}</span>
                </div>
                <span className="text-sm text-muted-foreground">
                  {[formatDate(expense.spent_on, locale), types(expense.cost_type), code && `${code.code} ${code.name}`, vendor?.name]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {writes && (
                  <EditExpense
                    {...form}
                    // A contact that stopped being a vendor stays choosable on its own expense.
                    vendors={vendor && !suppliers.includes(vendor) ? [...suppliers, vendor] : suppliers}
                    expense={{
                      id: expense.id,
                      spentOn: expense.spent_on,
                      amountCents: expense.amount_cents,
                      description: expense.description,
                      costType: expense.cost_type,
                      costCodeId: expense.cost_code_id,
                      vendorId: expense.vendor_id,
                    }}
                  />
                )}
                {canManageCompany(role) && <DeleteExpenseForm id={expense.id} />}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
