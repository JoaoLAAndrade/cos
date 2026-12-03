// What a client sees: only the frozen snapshot, in the language of the document.
import type { Metadata } from "next";
import type { ReactNode } from "react";
import type { ChangeOrderSnapshot, ClientLine } from "@/lib/documents/snapshot";
import { formatDate, formatQty, formatUSD } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/locale";
import { documentTexts } from "@/lib/pdf/layout";
import { loadLogo } from "@/lib/signing/server";

export function documentMetadata(title: string, orgName?: string): Metadata {
  return {
    title,
    description: orgName ?? title,
    robots: { index: false, follow: false },
    // The address of this page is a secret: it is not passed on to other sites.
    referrer: "no-referrer",
  };
}

export function Notice({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div role="status" className="flex flex-col gap-2 rounded-lg border bg-muted p-4">
      <p className="font-semibold">{title}</p>
      {children}
    </div>
  );
}

/** Unknown, revoked and expired links look the same and show nothing. */
export function InvalidLink() {
  const t = documentTexts[DEFAULT_LOCALE].public;
  return (
    <main lang={DEFAULT_LOCALE} className="mx-auto w-full max-w-2xl p-4">
      <Notice title={t.invalidTitle}>
        <p className="text-sm">{t.invalidHelp}</p>
      </Notice>
    </main>
  );
}

type Props = {
  /** Any client document: only what all of them have. */
  snapshot: Omit<ChangeOrderSnapshot, "description" | "validUntil" | "linesHash"> & { validUntil?: string };
  title: string;
  /** Replaces the "date · valid until" line. */
  dates?: string;
  /** What is being proposed, above the items. */
  description?: string;
  groups: { name?: string; lines: ClientLine[] }[];
  totalTestId: string;
  notice?: ReactNode;
  /** Under the total, inside the list of totals. */
  extraTotal?: ReactNode;
  /** After the terms: download and signature. */
  children?: ReactNode;
};

export async function PublicDocument({ snapshot: s, title, dates, description, groups, totalTestId, notice, extraTotal, children }: Props) {
  const language = s.language;
  const t = documentTexts[language];
  const logo = await loadLogo(s);
  const usd = (cents: number) => formatUSD(cents, language);
  return (
    <main lang={language} className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4 pb-12 break-words">
      <header className="flex flex-col gap-1 border-b-2 border-foreground pb-4">
        {logo && (
          // Inline data, so no storage address (with its ids) reaches the client.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`data:image/${logo[0] === 0x89 ? "png" : "jpeg"};base64,${Buffer.from(logo).toString("base64")}`}
            alt=""
            className="mb-2 max-h-16 max-w-48 self-start object-contain"
          />
        )}
        <p className="text-lg font-semibold">{s.org.name}</p>
        {[s.org.address, s.org.phone, s.org.license && `${t.license} ${s.org.license}`].map(
          (value, i) => value && <p key={i} className="text-sm text-muted-foreground">{value}</p>,
        )}
        <h1 className="mt-3 text-2xl font-bold">
          {title} {s.number}
        </h1>
        <p className="text-sm">
          {dates ?? `${t.date}: ${formatDate(s.issuedOn, language)} · ${t.validUntil}: ${formatDate(s.validUntil!, language)}`}
        </p>
      </header>

      {notice}

      <section className="grid gap-4 sm:grid-cols-2">
        <div>
          <h2 className="text-xs font-semibold text-muted-foreground uppercase">{t.preparedFor}</h2>
          <p className="font-medium">{s.customer.name}</p>
          {[s.customer.address, s.customer.phone, s.customer.email].map((value, i) => value && <p key={i} className="text-sm">{value}</p>)}
        </div>
        <div>
          <h2 className="text-xs font-semibold text-muted-foreground uppercase">{t.project}</h2>
          <p className="font-medium">{s.job.name}</p>
          {s.job.address && <p className="text-sm">{s.job.address}</p>}
        </div>
      </section>

      {description && <p className="whitespace-pre-line">{description}</p>}

      {groups.map((group, g) => (
        <section key={g}>
          {group.name && <h2 className="border-b pb-1 font-semibold">{group.name}</h2>}
          <ul className="divide-y">
            {group.lines.map((line, i) => (
              <li key={i} aria-label={line.description} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p>{line.description}</p>
                  <p className="text-sm text-muted-foreground tabular-nums">
                    {formatQty(line.qty, line.unit, language)} × {usd(line.unitPriceCents)}
                  </p>
                </div>
                <p className="font-medium tabular-nums">{usd(line.amountCents)}</p>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <dl className="flex flex-col gap-1 border-t-2 border-foreground pt-3 tabular-nums">
        <div className="flex justify-between">
          <dt>{t.subtotal}</dt>
          <dd>{usd(s.totals.subtotalCents)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>{t.salesTax}</dt>
          <dd>{usd(s.totals.taxCents)}</dd>
        </div>
        <div className="flex justify-between text-xl font-bold">
          <dt>{t.total}</dt>
          <dd data-testid={totalTestId}>{usd(s.totals.totalCents)}</dd>
        </div>
        {extraTotal}
      </dl>

      {s.terms && (
        <section>
          <h2 className="text-xs font-semibold text-muted-foreground uppercase">{t.terms}</h2>
          <p className="text-sm whitespace-pre-line">{s.terms}</p>
        </section>
      )}

      {children}
    </main>
  );
}
