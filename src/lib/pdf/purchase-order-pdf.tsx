import { Text, View } from "@react-pdf/renderer";
import type { PurchaseOrderSnapshot } from "../purchasing/snapshot";
import { type Assets, DocumentLayout, documentTexts, LineTable, type Signature, SignatureBlock, styles, Totals } from "./layout";

export function PurchaseOrderPdf({ s, signature, assets }: { s: PurchaseOrderSnapshot; signature?: Signature; assets?: Assets }) {
  const t = documentTexts[s.language];
  return (
    <DocumentLayout
      language={s.language}
      org={s.org}
      customer={s.vendor}
      partyLabel={t.vendor}
      job={s.job}
      number={s.number}
      title={s.kind === "work_order" ? t.workOrderTitle : t.purchaseOrderTitle}
      dates={[[t.date, s.issuedOn]]}
      assets={assets}
    >
      {s.scope && (
        <View style={{ marginBottom: 12 }}>
          <Text style={styles.label}>{t.scope}</Text>
          <Text>{s.scope}</Text>
        </View>
      )}
      <LineTable
        language={s.language}
        priceLabel={t.unitCost}
        groups={[{ lines: s.lines.map((l) => ({ ...l, unitPriceCents: l.unitCostCents })) }]}
      />
      <Totals language={s.language} rows={[{ label: t.total, cents: s.totalCents, strong: true }]} />
      <SignatureBlock language={s.language} signature={signature} />
    </DocumentLayout>
  );
}
