"use client";

import { BriefcaseBusiness, CalendarDays, Clock, FileSpreadsheet, Package, Receipt, Settings, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "cn";
import type { AppRole } from "@/lib/auth/members";
import { can } from "@/lib/auth/permissions";

// `key` is the namespace whose `title` names the screen.
const NAV_ITEMS = [
  { href: "/my-week", key: "myWeek", icon: CalendarDays },
  { href: "/time", key: "time", icon: Clock },
  { href: "/jobs", key: "jobs", icon: BriefcaseBusiness },
  { href: "/contacts", key: "contacts", icon: Users },
  { href: "/bills", key: "bills", icon: Receipt, capability: "bills.read" },
  { href: "/reports/1099", key: "reports", icon: FileSpreadsheet, capability: "report1099.read", wideOnly: true },
  { href: "/catalog", key: "catalog", icon: Package, capability: "catalog.readCost" },
  { href: "/settings", key: "settings", icon: Settings },
] as const;

export function NavLinks({ role, className, activeClassName, phone }: { role: AppRole; className: string; activeClassName: string; phone?: boolean }) {
  const t = useTranslations();
  const pathname = usePathname();

  // The phone bar has no room for more: a `wideOnly` screen is linked from another one there.
  const items = NAV_ITEMS.filter((item) => (!("capability" in item) || can(role, item.capability)) && !(phone && "wideOnly" in item));

  return items.map(({ href, key, icon: Icon }) => {
    const active = pathname === href || pathname.startsWith(`${href}/`);
    return (
      <Link
        key={href}
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(className, active ? activeClassName : "text-muted-foreground")}
      >
        <Icon aria-hidden className="size-5" />
        {t(`${key}.title`)}
      </Link>
    );
  });
}
