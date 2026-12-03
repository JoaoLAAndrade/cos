import { getTranslations } from "next-intl/server";
import { BottomNav } from "@/components/app-shell/bottom-nav";
import { Sidebar } from "@/components/app-shell/sidebar";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Button } from "@/components/ui/button";
import { UiMessages } from "@/components/ui-messages";
import { getMembership } from "@/lib/auth/active-org";
import { signOut } from "../(auth)/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Pages must still call requireUser/getActiveOrgId: layouts are not re-run on every navigation.
  const { role } = await getMembership();
  const t = await getTranslations("auth");

  return (
    <UiMessages>
      <div className="flex flex-1">
        <Sidebar role={role} />
        {/* Bottom padding keeps the last control clear of the phone's navigation bar. */}
        <div className="flex min-w-0 flex-1 flex-col pb-20 md:pb-0">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
            <LanguageSwitcher />
            <form action={signOut}>
              <Button type="submit" variant="ghost">
                {t("signOut")}
              </Button>
            </form>
          </header>
          {children}
        </div>
        <BottomNav role={role} />
      </div>
    </UiMessages>
  );
}
