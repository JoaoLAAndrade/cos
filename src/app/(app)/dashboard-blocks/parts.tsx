import Link from "next/link";

/** Shared pieces of the dashboard blocks. */
export function Block({ title, testId, children }: { title: string; testId?: string; children: React.ReactNode }) {
  return (
    <section data-testid={testId} className="flex min-w-0 flex-col gap-2">
      <h2 className="font-medium">{title}</h2>
      {children}
    </section>
  );
}

export function Figure({ label, value, testId, alert }: { label: string; value: string; testId: string; alert?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg border p-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd data-testid={testId} className={`text-lg font-semibold break-words ${alert ? "text-destructive" : ""}`}>
        {value}
      </dd>
    </div>
  );
}

export function LinkList({ items, none }: { items: { id: string; href: string; title: string; detail: string }[]; none: string }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{none}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {items.map((item) => (
        <li key={item.id}>
          <Link href={item.href} className="flex flex-col rounded-lg border p-3 hover:bg-muted">
            <span className="font-medium break-words">{item.title}</span>
            <span className="text-sm break-words text-muted-foreground">{item.detail}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
