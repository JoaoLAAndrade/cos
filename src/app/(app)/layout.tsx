import { getTranslations } from "next-intl/server";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Button } from "@/components/ui/button";
import { getActiveOrgId } from "@/lib/auth/active-org";
import { signOut } from "../(auth)/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Pages must still call requireUser/getActiveOrgId: layouts are not re-run on every navigation.
  await getActiveOrgId();
  const t = await getTranslations("auth");

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
        <LanguageSwitcher />
        <form action={signOut}>
          <Button type="submit" variant="ghost">
            {t("signOut")}
          </Button>
        </form>
      </header>
      {children}
    </>
  );
}
