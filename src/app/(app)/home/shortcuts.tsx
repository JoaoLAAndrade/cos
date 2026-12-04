import { Banknote, Camera, Clock, FilePlus2, type LucideIcon, Plus, Receipt } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { AppRole } from "@/lib/auth/members";
import { homeShortcuts } from "@/lib/dashboard/metrics";

const ICONS: Record<ReturnType<typeof homeShortcuts>[number]["id"], LucideIcon> = {
  newJob: Plus,
  newEstimate: FilePlus2,
  clock: Clock,
  payment: Banknote,
  expense: Receipt,
  photo: Camera,
};

/** The big buttons: what this person does most, one tap away. */
export async function Shortcuts({ role }: { role: AppRole }) {
  const t = await getTranslations("home");

  return (
    <nav data-testid="home-shortcuts" aria-label={t("shortcutsTitle")}>
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
        {homeShortcuts(role).map(({ id, href }) => {
          const Icon = ICONS[id];
          return (
            <li key={id} className="flex">
              <Link
                href={href}
                className="flex min-h-28 w-full flex-col items-start justify-between gap-3 rounded-xl border bg-card p-4 font-semibold shadow-xs transition-colors hover:border-brand hover:bg-brand-muted"
              >
                <span aria-hidden className="flex size-11 items-center justify-center rounded-lg bg-brand text-brand-foreground">
                  <Icon className="size-5" />
                </span>
                <span className="break-words">{t(`shortcuts.${id}`)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
