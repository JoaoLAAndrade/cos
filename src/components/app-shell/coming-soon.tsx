import { getTranslations } from "next-intl/server";
import { getActiveOrgId } from "@/lib/auth/active-org";

export async function ComingSoon({ section }: { section: "jobs" | "contacts" | "catalog" }) {
  await getActiveOrgId();
  const t = await getTranslations();
  return (
    <main className="flex flex-col gap-2 p-4">
      <h1 className="text-2xl font-semibold">{t(`${section}.title`)}</h1>
      <p className="text-muted-foreground">{t("nav.comingSoon")}</p>
    </main>
  );
}
