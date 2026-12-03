"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "cn";
import type { AppRole } from "@/lib/auth/members";
import { visibleJobTabs } from "./tabs";

export function JobTabs({ jobId, role }: { jobId: string; role: AppRole }) {
  const t = useTranslations("jobs.tabs");
  const pathname = usePathname();
  const base = `/jobs/${jobId}`;

  return (
    <nav className="flex flex-wrap gap-1 border-b pb-2">
      {visibleJobTabs(role).map(({ slug, key }) => {
        const href = slug ? `${base}/${slug}` : base;
        const active = pathname === href;
        return (
          <Link
            key={key}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn("rounded-lg px-3 py-1.5 text-sm", active ? "bg-muted font-medium" : "text-muted-foreground")}
          >
            {t(key)}
          </Link>
        );
      })}
    </nav>
  );
}
