import { useTranslations } from "next-intl";
import { NavLinks } from "./nav-links";

export function BottomNav() {
  const t = useTranslations("nav");
  return (
    <nav
      data-testid="bottom-nav"
      aria-label={t("title")}
      className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-4 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <NavLinks className="flex min-w-0 flex-col items-center gap-1 px-1 py-2 text-xs" activeClassName="font-semibold" />
    </nav>
  );
}
