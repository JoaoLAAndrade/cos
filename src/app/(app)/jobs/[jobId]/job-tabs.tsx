"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "cn";
import { JOB_TABS } from "./tabs";

export function JobTabs({ jobId }: { jobId: string }) {
  const t = useTranslations("jobs.tabs");
  const pathname = usePathname();
  const base = `/jobs/${jobId}`;
  const tabs = [{ slug: "", key: "summary" } as const, ...JOB_TABS];

  return (
    <nav className="flex flex-wrap gap-1 border-b pb-2">
      {tabs.map(({ slug, key }) => {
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
