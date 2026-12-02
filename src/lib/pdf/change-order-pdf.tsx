import { Text, View } from "@react-pdf/renderer";
import type { ChangeOrderSnapshot } from "../documents/snapshot";
import {
  type Assets, DocumentLayout, documentTexts, LineTable, type Signature, SignatureBlock, styles, Terms, Totals,
} from "./layout";

export function ChangeOrderPdf({ s, signature, assets }: { s: ChangeOrderSnapshot; signature?: Signature; assets?: Assets }) {
  const t = documentTexts[s.language];
  return (
    <DocumentLayout
      {...s}
      title={t.changeOrderTitle}
      dates={[[t.date, s.issuedOn], [t.validUntil, s.validUntil]]}
      assets={assets}
    >
      <View style={{ marginBottom: 12 }}>
        <Text style={styles.label}>{t.description}</Text>
        <Text>{s.description}</Text>
      </View>
      <LineTable language={s.language} groups={[{ lines: s.looseLines }]} />
      <Totals
        language={s.language}
        rows={[
          { label: t.subtotal, cents: s.totals.subtotalCents },
          { label: t.salesTax, cents: s.totals.taxCents },
          { label: t.total, cents: s.totals.totalCents, strong: true },
        ]}
      />
      <Terms language={s.language} terms={s.terms} />
      <SignatureBlock language={s.language} signature={signature} />
    </DocumentLayout>
  );
}
