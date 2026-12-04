"use client";

import { BriefcaseBusiness, CalendarDays, Clock, FileSpreadsheet, House, LayoutDashboard, Package, Receipt, Settings, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "cn";
import type { AppRole } from "@/lib/auth/members";
import { can } from "@/lib/auth/permissions";

// `key` is the namespace whose `title` names the screen.
const NAV_ITEMS = [
  // On the phone these two are in the top bar.
  { href: "/", key: "home", icon: House, wideOnly: true },
  { href: "/dashboard", key: "dashboard", icon: LayoutDashboard, capability: "costing.cost", wideOnly: true },
  { href: "/my-week", key: "myWeek", icon: CalendarDays },
  { href: "/time", key: "time", icon: Clock },
  { href: "/jobs", key: "jobs", icon: BriefcaseBusiness },
  { href: "/contacts", key: "contacts", icon: Users },
  { href: "/bills", key: "bills", icon: Receipt, capability: "bills.read" },
  { href: "/reports/1099", key: "reports", icon: FileSpreadsheet, capability: "report1099.read", wideOnly: true },
  { href: "/catalog", key: "catalog", icon: Package, capability: "catalog.readCost" },
  { href: "/settings", key: "settings", icon: Settings },
] as const;

type Props = { role: AppRole; className: string; activeClassName: string; idleClassName?: string; phone?: boolean };

export function NavLinks({ role, className, activeClassName, idleClassName = "text-muted-foreground", phone }: Props) {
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
        className={cn(className, active ? activeClassName : idleClassName)}
      >
        <Icon aria-hidden className="size-5" />
        {t(`${key}.title`)}
      </Link>
    );
  });
}
