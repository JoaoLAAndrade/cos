import type { Metadata } from "next";
import { documentMetadata, InvalidLink, Notice, PublicDocument } from "@/components/public-document";
import { formatDate, formatUSD } from "@/lib/format";
import { findByToken, publicInvoice } from "@/lib/invoicing/server";
import { DEFAULT_LOCALE } from "@/lib/locale";
import { documentTexts } from "@/lib/pdf/layout";

export async function generateMetadata({ params }: PageProps<"/i/[token]">): Promise<Metadata> {
  const invoice = await findByToken((await params).token);
  if (!invoice) return documentMetadata(documentTexts[DEFAULT_LOCALE].publicInvoice.pageTitle);
  const { snapshot: s } = await publicInvoice(invoice);
  return documentMetadata(`${documentTexts[s.language].invoiceTitles[s.kind]} ${s.number} · ${s.org.name}`, s.org.name);
}

/** Read only: payments are made outside the app and typed in by the company. */
export default async function PublicInvoicePage({ params }: PageProps<"/i/[token]">) {
  const { token } = await params;
  const invoice = await findByToken(token);
  if (!invoice) return <InvalidLink />;

  const { snapshot: s, paymentInstructions } = await publicInvoice(invoice);
  const t = documentTexts[s.language];
  const paid = s.totals.balanceCents === 0;
  const total = (label: string, cents: number, testId: string, className = "") => (
    <div className={`flex justify-between ${className}`}>
      <dt>{label}</dt>
      <dd data-testid={testId}>{formatUSD(cents, s.language)}</dd>
    </div>
  );

  return (
    <PublicDocument
      snapshot={{ ...s, looseLines: s.lines, terms: null }}
      title={t.invoiceTitles[s.kind]}
      dates={`${t.date}: ${formatDate(s.issuedOn, s.language)} · ${t.dueDate}: ${formatDate(s.dueOn, s.language)}`}
      groups={[{ lines: s.lines }]}
      totalTestId="invoice-total"
      notice={
        paid ? (
          <Notice title={t.publicInvoice.paidTitle}>
            <p className="text-sm">{t.publicInvoice.paidHelp}</p>
          </Notice>
        ) : null
      }
      extraTotal={
        <>
          {total(t.amountPaid, s.totals.paidCents, "invoice-paid")}
          {total(t.balanceDue, s.totals.balanceCents, "invoice-balance", "text-xl font-bold")}
        </>
      }
    >
      {!paid && paymentInstructions && (
        <section>
          <h2 className="text-xs font-semibold text-muted-foreground uppercase">{t.publicInvoice.howToPay}</h2>
          <p className="text-sm whitespace-pre-line">{paymentInstructions}</p>
        </section>
      )}
      <a href={`/i/${token}/pdf`} className="w-fit font-medium underline">
        {t.public.downloadPdf}
      </a>
    </PublicDocument>
  );
}
