import { getTranslations } from "next-intl/server";
import { getActiveOrgId } from "@/lib/auth/active-org";
import { createServerSupabase } from "@/lib/supabase/server";

export default async function Home() {
  const orgId = await getActiveOrgId();
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("organizations").select("name").eq("id", orgId).single();
  if (error) throw new Error(`organization unavailable: ${error.message}`);
  const t = await getTranslations("common");

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-sm text-muted-foreground">
        {t("appName")} · {t("tagline")}
      </p>
      <h1 className="text-3xl font-semibold tracking-tight">{data.name}</h1>
      <p className="max-w-md text-muted-foreground">{t("welcome")}</p>
    </main>
  );
}
