import type { LucideIcon } from "lucide-react";
import { cn } from "cn";

export function KpiGrid({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <dl aria-label={label} className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 xl:grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))]">
      {children}
    </dl>
  );
}

type Note = { label: string; value: string; testId: string; alert?: boolean };

export function Kpi({ icon: Icon, label, value, testId, note, alert, highlight }: {
  icon: LucideIcon; label: string; value: string; testId: string; note?: Note; alert?: boolean; highlight?: boolean;
}) {
  const quiet = highlight ? "text-primary-foreground/80" : "text-muted-foreground";
  return (
    <div className={cn("flex min-w-0 flex-col gap-2 rounded-xl border p-4 shadow-xs", highlight ? "border-primary bg-primary text-primary-foreground min-[360px]:col-span-2 xl:col-span-1" : "bg-card")}>
      <dt className={cn("flex items-start justify-between gap-2 text-sm", quiet)}>
        <span className="min-w-0 break-words">{label}</span>
        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-muted text-brand">
          <Icon className="size-4" />
        </span>
      </dt>
      <dd data-testid={testId} className={cn("font-heading text-2xl font-bold break-words tabular-nums", alert && (highlight ? "underline decoration-destructive decoration-4" : "text-destructive"))}>
        {value}
      </dd>
      {note && (
        <dd className={cn("mt-auto flex flex-wrap gap-x-1 text-sm", quiet)}>
          {note.label}:
          <span data-testid={note.testId} className={cn("font-semibold tabular-nums", note.alert && "text-destructive")}>
            {note.value}
          </span>
        </dd>
      )}
    </div>
  );
}
