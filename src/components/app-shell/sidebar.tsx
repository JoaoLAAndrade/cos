import { useTranslations } from "next-intl";
import type { AppRole } from "@/lib/auth/members";
import { NavLinks } from "./nav-links";

export function Sidebar({ role }: { role: AppRole }) {
  const t = useTranslations();
  return (
    <aside data-testid="sidebar" className="hidden w-56 shrink-0 flex-col gap-4 border-r p-4 md:flex">
      <p className="px-3 font-semibold">{t("common.appName")}</p>
      <nav aria-label={t("nav.title")} className="flex flex-col gap-1">
        <NavLinks role={role} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm" activeClassName="bg-muted font-medium" />
      </nav>
    </aside>
  );
}
