import { Text, View } from "@react-pdf/renderer";
import type { ProposalSnapshot } from "../documents/snapshot";
import { formatUSD } from "../format";
import { depositAmount } from "../invoicing/calc";
import {
  type Assets, DocumentLayout, documentTexts, fill, LineTable, type Signature, SignatureBlock, styles, Terms, Totals,
} from "./layout";

export function ProposalPdf({ s, signature, assets }: { s: ProposalSnapshot; signature?: Signature; assets?: Assets }) {
  const t = documentTexts[s.language];
  const loose = s.looseLines.length ? [{ name: s.areas.length ? t.otherItems : undefined, lines: s.looseLines }] : [];
  return (
    <DocumentLayout
      {...s}
      title={t.proposalTitle}
      dates={[[t.date, s.issuedOn], [t.validUntil, s.validUntil]]}
      assets={assets}
    >
      <LineTable language={s.language} groups={[...s.areas, ...loose]} />
      <Totals
        language={s.language}
        rows={[
          { label: t.subtotal, cents: s.totals.subtotalCents },
          { label: t.salesTax, cents: s.totals.taxCents },
          { label: t.total, cents: s.totals.totalCents, strong: true },
        ]}
      />
      {s.depositBp > 0 && (
        <View style={styles.totals}>
          <View style={styles.totalRow}>
            <Text>{fill(t.depositDue, { percent: s.depositBp / 100 })}</Text>
            <Text style={styles.bold}>{formatUSD(depositAmount(s.totals.totalCents, s.depositBp), s.language)}</Text>
          </View>
        </View>
      )}
      <Terms language={s.language} terms={s.terms} />
      <SignatureBlock language={s.language} signature={signature} />
    </DocumentLayout>
  );
}
