import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button";
import { getMembership } from "@/lib/auth/active-org";
import { canManageCompany } from "@/lib/auth/members";
import { createServerSupabase } from "@/lib/supabase/server";
import { CompanyForm, LogoForm } from "./settings-forms";

export default async function SettingsPage() {
  const { orgId, role } = await getMembership();
  const t = await getTranslations("settings");
  const title = <h1 className="text-2xl font-semibold">{t("title")}</h1>;
  if (!canManageCompany(role)) return <main className="flex flex-col gap-4 p-4">{title}</main>;

  const supabase = await createServerSupabase();
  const { data: org, error } = await supabase.from("organizations").select("*").eq("id", orgId).single();
  if (error) throw new Error(`organization unavailable: ${error.message}`);
  // A missing file leaves the link empty instead of taking the whole screen down.
  const logo = org.logo_path ? await supabase.storage.from("logos").createSignedUrl(org.logo_path, 3600) : null;

  return (
    <main className="flex w-full max-w-xl flex-col gap-6 p-4">
      {title}
      <Link href="/settings/members" className={buttonVariants({ variant: "outline" })}>
        {t("members")}
      </Link>
      <h2 className="text-lg font-medium">{t("company")}</h2>
      <CompanyForm org={org} />
      <LogoForm logoUrl={logo?.data?.signedUrl ?? null} />
    </main>
  );
}
