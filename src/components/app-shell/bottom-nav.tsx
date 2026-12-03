import { useTranslations } from "next-intl";
import type { AppRole } from "@/lib/auth/members";
import { NavLinks } from "./nav-links";

export function BottomNav({ role }: { role: AppRole }) {
  const t = useTranslations("nav");
  return (
    <nav
      data-testid="bottom-nav"
      aria-label={t("title")}
      className="fixed inset-x-0 bottom-0 z-10 grid auto-cols-fr grid-flow-col border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <NavLinks role={role} className="flex min-w-0 flex-col items-center gap-1 px-1 py-2 text-xs" activeClassName="font-semibold" />
    </nav>
  );
}
