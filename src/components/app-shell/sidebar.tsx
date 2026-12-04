import { useTranslations } from "next-intl";
import type { AppRole } from "@/lib/auth/members";
import { BrandMark } from "./brand-mark";
import { NavLinks } from "./nav-links";

export function Sidebar({ role }: { role: AppRole }) {
  const t = useTranslations();
  return (
    <aside data-testid="sidebar" className="hidden w-60 shrink-0 flex-col gap-6 bg-sidebar p-4 text-sidebar-foreground md:flex">
      <div className="flex items-center gap-3 px-1">
        <BrandMark />
        <p className="font-heading text-xl font-bold tracking-wide">{t("common.appName")}</p>
      </div>
      <nav aria-label={t("nav.title")} className="flex flex-col gap-1">
        <NavLinks
          role={role}
          className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          activeClassName="bg-sidebar-accent font-semibold text-sidebar-accent-foreground [&_svg]:text-sidebar-primary"
          idleClassName="text-sidebar-foreground/85"
        />
      </nav>
    </aside>
  );
}
