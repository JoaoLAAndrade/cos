"use client";

import { BriefcaseBusiness, Package, Settings, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "cn";

// `key` is the namespace whose `title` names the screen.
const NAV_ITEMS = [
  { href: "/jobs", key: "jobs", icon: BriefcaseBusiness },
  { href: "/contacts", key: "contacts", icon: Users },
  { href: "/catalog", key: "catalog", icon: Package },
  { href: "/settings", key: "settings", icon: Settings },
] as const;

export function NavLinks({ className, activeClassName }: { className: string; activeClassName: string }) {
  const t = useTranslations();
  const pathname = usePathname();

  return NAV_ITEMS.map(({ href, key, icon: Icon }) => {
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
