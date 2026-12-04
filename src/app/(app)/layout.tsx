import { LayoutDashboard } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BrandMark } from "@/components/app-shell/brand-mark";
import { BottomNav } from "@/components/app-shell/bottom-nav";
import { Sidebar } from "@/components/app-shell/sidebar";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Button, buttonVariants } from "@/components/ui/button";
import { UiMessages } from "@/components/ui-messages";
import { getMembership } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { signOut } from "../(auth)/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Pages must still call requireUser/getActiveOrgId: layouts are not re-run on every navigation.
  const { role } = await getMembership();
  const t = await getTranslations();

  return (
    <UiMessages>
      <div className="flex flex-1">
        <Sidebar role={role} />
        {/* Bottom padding keeps the last control clear of the phone's navigation bar. */}
        <div className="flex min-w-0 flex-1 flex-col pb-20 md:pb-0">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-3">
            <div className="flex items-center gap-2">
              <Link href="/" aria-label={t("home.title")} className="rounded-lg md:hidden">
                <BrandMark />
              </Link>
              {can(role, "costing.cost") && (
                <Link href="/dashboard" aria-label={t("dashboard.title")} className={buttonVariants({ variant: "ghost", className: "size-9 md:hidden" })}>
                  <LayoutDashboard className="size-5" />
                </Link>
              )}
              <LanguageSwitcher />
            </div>
            <form action={signOut}>
              <Button type="submit" variant="ghost">
                {t("auth.signOut")}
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
