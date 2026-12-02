import type { InvoiceSnapshot } from "../documents/snapshot";
import { type Assets, DocumentLayout, documentTexts, LineTable, Totals } from "./layout";

export function InvoicePdf({ s, assets }: { s: InvoiceSnapshot; assets?: Assets }) {
  const t = documentTexts[s.language];
  return (
    <DocumentLayout
      {...s}
      title={t.invoiceTitles[s.kind]}
      dates={[[t.date, s.issuedOn], [t.dueDate, s.dueOn]]}
      assets={assets}
    >
      <LineTable language={s.language} groups={[{ lines: s.lines }]} />
      <Totals
        language={s.language}
        rows={[
          { label: t.subtotal, cents: s.totals.subtotalCents },
          { label: t.salesTax, cents: s.totals.taxCents },
          { label: t.total, cents: s.totals.totalCents },
          { label: t.amountPaid, cents: s.totals.paidCents },
          { label: t.balanceDue, cents: s.totals.balanceCents, strong: true },
        ]}
      />
    </DocumentLayout>
  );
}
