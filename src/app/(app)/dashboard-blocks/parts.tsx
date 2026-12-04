import { ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";

/** Shared pieces of the home screen and the dashboard. */
export function Block({ title, icon: Icon, testId, children }: { title: string; icon?: LucideIcon; testId?: string; children: React.ReactNode }) {
  return (
    <section data-testid={testId} className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4 shadow-xs md:p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        {Icon && <Icon aria-hidden className="size-5 shrink-0 text-brand" />}
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Nothing to show: say so kindly and, when there is something to do, offer it. */
export function EmptyState({ icon: Icon, text, children }: { icon: LucideIcon; text: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-4 py-6 text-center">
      <span aria-hidden className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="size-5" />
      </span>
      <p className="text-sm text-muted-foreground">{text}</p>
      {children}
    </div>
  );
}

export type LinkItem = { id: string; href: string; title: string; detail: string; value?: string; flag?: string };

export function LinkList({ items, none, icon }: { items: LinkItem[]; none: string; icon: LucideIcon }) {
  if (items.length === 0) return <EmptyState icon={icon} text={none} />;
  return (
    <ul className="flex flex-col divide-y">
      {items.map((item) => (
        <li key={item.id}>
          <Link href={item.href} className="-mx-2 flex min-h-11 items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium break-words">{item.title}</span>
              <span className="text-sm break-words text-muted-foreground">{item.detail}</span>
            </span>
            {item.flag && <span className="shrink-0 rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">{item.flag}</span>}
            {item.value && <span className="shrink-0 font-semibold tabular-nums">{item.value}</span>}
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function PageSkeleton({ label }: { label: string }) {
  const bar = "animate-pulse rounded-xl bg-muted motion-reduce:animate-none";
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-4">
      <div className={cn(bar, "h-32")} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={cn(bar, "h-24")} />
        ))}
      </div>
      <div className={cn(bar, "h-64")} />
    </div>
  );
}
