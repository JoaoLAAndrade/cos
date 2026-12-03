import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireCapability } from "@/lib/auth/active-org";
import { createServerSupabase } from "@/lib/supabase/server";
import { JobForm } from "./job-form";

export default async function NewJobPage() {
  const { orgId } = await requireCapability("jobs.write");
  const t = await getTranslations("jobs");
  const supabase = await createServerSupabase();
  const [org, customers] = await Promise.all([
    supabase.from("organizations").select("default_deposit_bp").eq("id", orgId).single(),
    supabase
      .from("contacts")
      .select("id, name")
      .eq("organization_id", orgId)
      .in("type", ["customer", "lead"])
      .order("name"),
  ]);
  if (org.error) throw new Error(`organization unavailable: ${org.error.message}`);
  if (customers.error) throw new Error(`contacts unavailable: ${customers.error.message}`);

  return (
    <main className="flex w-full max-w-xl flex-col gap-4 p-4">
      <Link href="/jobs" className="text-sm underline">
        {t("back")}
      </Link>
      <h1 className="text-2xl font-semibold">{t("new")}</h1>
      {customers.data.length === 0 ? (
        <p>
          {t("noCustomers")}{" "}
          <Link href="/contacts" className="underline">
            {t("goToContacts")}
          </Link>
        </p>
      ) : (
        <JobForm customers={customers.data} depositBp={org.data.default_deposit_bp} />
      )}
    </main>
  );
}
