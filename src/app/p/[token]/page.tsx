// What the client sees: only the frozen snapshot, in the language of the document.
import type { Metadata } from "next";
import type { ReactNode } from "react";
import type { ClientLine } from "@/lib/documents/snapshot";
import { formatDate, formatQty, formatUSD } from "@/lib/format";
import { depositAmount } from "@/lib/invoicing/calc";
import { DEFAULT_LOCALE, parseLocale } from "@/lib/locale";
import { documentTexts, fill } from "@/lib/pdf/layout";
import { proposalState } from "@/lib/proposals/rules";
import { findByToken, loadLogo, snapshotOf } from "@/lib/proposals/server";
import { SignForm } from "./sign-form";

export async function generateMetadata({ params }: PageProps<"/p/[token]">): Promise<Metadata> {
  const proposal = await findByToken((await params).token);
  const t = documentTexts[parseLocale(proposal?.language ?? DEFAULT_LOCALE)];
  const snapshot = proposal && snapshotOf(proposal);
  return {
    title: snapshot ? `${t.proposalTitle} ${snapshot.number} · ${snapshot.org.name}` : t.proposalTitle,
    description: snapshot?.org.name ?? t.proposalTitle,
    robots: { index: false, follow: false },
    // The address of this page is a secret: it is not passed on to other sites.
    referrer: "no-referrer",
  };
}

function Notice({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div role="status" className="flex flex-col gap-2 rounded-lg border bg-muted p-4">
      <p className="font-semibold">{title}</p>
      {children}
    </div>
  );
}

export default async function PublicProposalPage({ params }: PageProps<"/p/[token]">) {
  const { token } = await params;
  const proposal = await findByToken(token);
  const state = proposal ? proposalState(proposal.status, proposal.expires_at) : null;

  // Unknown, revoked and expired links look the same and show nothing.
  if (!proposal || state === "revoked" || state === "expired") {
    const t = documentTexts[DEFAULT_LOCALE].public;
    return (
      <main lang={DEFAULT_LOCALE} className="mx-auto w-full max-w-2xl p-4">
        <Notice title={t.invalidTitle}>
          <p className="text-sm">{t.invalidHelp}</p>
        </Notice>
      </main>
    );
  }

  const language = parseLocale(proposal.language);
  const t = documentTexts[language];
  const s = snapshotOf(proposal);
  const logo = await loadLogo(s);
  const usd = (cents: number) => formatUSD(cents, language);
  const groups: { name?: string; lines: ClientLine[] }[] = [
    ...s.areas,
    ...(s.looseLines.length ? [{ name: s.areas.length ? t.otherItems : undefined, lines: s.looseLines }] : []),
  ];
  const download = (
    <a href={`/p/${token}/pdf`} className="w-fit font-medium underline">
      {t.public.downloadPdf}
    </a>
  );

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
          {t.proposalTitle} {s.number}
        </h1>
        <p className="text-sm">
          {t.date}: {formatDate(s.issuedOn, language)} · {t.validUntil}: {formatDate(s.validUntil, language)}
        </p>
      </header>

      {state === "accepted" && (
        <Notice title={t.public.acceptedTitle}>
          <p className="text-sm">{t.public.acceptedHelp}</p>
          {download}
        </Notice>
      )}
      {state === "declined" && (
        <Notice title={t.public.declinedTitle}>
          <p className="text-sm">{t.public.declinedHelp}</p>
        </Notice>
      )}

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
          <dd data-testid="proposal-total">{usd(s.totals.totalCents)}</dd>
        </div>
        {s.depositBp > 0 && (
          <div className="flex justify-between gap-3 pt-2">
            <dt>{fill(t.depositDue, { percent: s.depositBp / 100 })}</dt>
            <dd className="font-semibold">{usd(depositAmount(s.totals.totalCents, s.depositBp))}</dd>
          </div>
        )}
      </dl>

      {s.terms && (
        <section>
          <h2 className="text-xs font-semibold text-muted-foreground uppercase">{t.terms}</h2>
          <p className="text-sm whitespace-pre-line">{s.terms}</p>
        </section>
      )}

      {state === "open" && (
        <>
          {download}
          <SignForm token={token} texts={t.public} />
        </>
      )}
    </main>
  );
}
