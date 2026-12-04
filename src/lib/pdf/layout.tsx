// Shared look of every client document. Texts come only from the `documents` namespace.
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { ReactNode } from "react";
import en from "../../../messages/en.json";
import ptBR from "../../../messages/pt-BR.json";
import type { ClientLine, Customer, Job, Org } from "../documents/snapshot";
import { formatDate, formatQty, formatUSD } from "../format";
import type { AppLocale } from "../locale";

export const documentTexts: Record<AppLocale, typeof en.documents> = { en: en.documents, "pt-BR": ptBR.documents };

export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => String(values[key] ?? match));

// No automatic hyphenation (it is English only); very long words are cut so they stay inside the column.
Font.registerHyphenationCallback((word) => word.match(/.{1,30}/gu) ?? [word]);

export type Signature = { name: string; signedAt: string; imagePng?: Uint8Array };
/** Files the snapshot only points to. The caller loads them. */
export type Assets = { logoImage?: Uint8Array };

export function imageSource(bytes: Uint8Array | undefined) {
  if (!bytes) return null;
  const format = bytes[0] === 0x89 && bytes[1] === 0x50 ? "png" : bytes[0] === 0xff && bytes[1] === 0xd8 ? "jpg" : null;
  return format ? { data: Buffer.from(bytes), format: format as "png" | "jpg" } : null;
}

// Do not set lineHeight on the page: react-pdf then drops the fixed footer.
export const styles = StyleSheet.create({
  page: { paddingTop: 40, paddingHorizontal: 40, paddingBottom: 56, fontFamily: "Helvetica", fontSize: 9.5, color: "#1f2937" },
  header: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 2, borderBottomColor: "#1f2937", paddingBottom: 12 },
  headerLeft: { width: "55%" },
  headerRight: { width: "42%", alignItems: "flex-end" },
  logo: { maxWidth: 150, maxHeight: 56, objectFit: "contain", alignSelf: "flex-start", marginBottom: 6 },
  orgName: { fontFamily: "Helvetica-Bold", fontSize: 13 },
  title: { fontFamily: "Helvetica-Bold", fontSize: 18, textAlign: "right", marginBottom: 4 },
  muted: { color: "#6b7280" },
  bold: { fontFamily: "Helvetica-Bold" },
  parties: { flexDirection: "row", justifyContent: "space-between", marginTop: 14, marginBottom: 14 },
  party: { width: "48%" },
  label: { fontFamily: "Helvetica-Bold", color: "#6b7280", fontSize: 8, textTransform: "uppercase", marginBottom: 2 },
  tableHead: { flexDirection: "row", backgroundColor: "#f3f4f6", paddingVertical: 5, paddingHorizontal: 4, fontFamily: "Helvetica-Bold" },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#e5e7eb", paddingVertical: 4, paddingHorizontal: 4 },
  group: { fontFamily: "Helvetica-Bold", fontSize: 10.5, marginTop: 10, marginBottom: 2, paddingHorizontal: 4 },
  colDescription: { width: "46%", paddingRight: 6 },
  colQty: { width: "18%", textAlign: "right" },
  colPrice: { width: "18%", textAlign: "right" },
  colAmount: { width: "18%", textAlign: "right" },
  totals: { alignSelf: "flex-end", width: "55%", marginTop: 12 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2, paddingHorizontal: 4 },
  strongRow: { fontFamily: "Helvetica-Bold", fontSize: 11.5, borderTopWidth: 1, borderTopColor: "#1f2937", paddingTop: 4, marginTop: 2 },
  section: { marginTop: 18 },
  signature: { marginTop: 24, borderTopWidth: 0.5, borderTopColor: "#9ca3af", paddingTop: 8 },
  signatureImage: { width: 180, height: 60, objectFit: "contain", marginBottom: 4 },
  footer: { position: "absolute", bottom: 24, left: 40, right: 40, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: "#9ca3af" },
});

export function DocumentLayout(props: {
  language: AppLocale;
  title: string;
  number: string;
  dates: [label: string, date: string][];
  org: Org;
  customer: Customer;
  /** Heading above `customer`; "Prepared for" when omitted. */
  partyLabel?: string;
  job: Job;
  assets?: Assets;
  children: ReactNode;
}) {
  const { org, customer, job, language, title, number } = props;
  const t = documentTexts[language];
  const logo = imageSource(props.assets?.logoImage);
  return (
    <Document title={`${title} ${number}`} author={org.name} language={language}>
      <Page size="LETTER" style={styles.page}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- PDF image, not HTML */}
            {logo && <Image src={logo} style={styles.logo} />}
            <Text style={styles.orgName}>{org.name}</Text>
            {org.address && <Text style={styles.muted}>{org.address}</Text>}
            {org.phone && <Text style={styles.muted}>{org.phone}</Text>}
            {org.license && <Text style={styles.muted}>{`${t.license} ${org.license}`}</Text>}
          </View>
          <View style={styles.headerRight}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.bold}>{number}</Text>
            {props.dates.map(([label, date]) => (
              <Text key={label}>{`${label}: ${formatDate(date, language)}`}</Text>
            ))}
          </View>
        </View>
        <View style={styles.parties}>
          <View style={styles.party}>
            <Text style={styles.label}>{props.partyLabel ?? t.preparedFor}</Text>
            <Text style={styles.bold}>{customer.name}</Text>
            {[customer.address, customer.phone, customer.email].map((v, i) => v && <Text key={i}>{v}</Text>)}
          </View>
          <View style={styles.party}>
            <Text style={styles.label}>{t.project}</Text>
            <Text style={styles.bold}>{job.name}</Text>
            {job.address && <Text>{job.address}</Text>}
          </View>
        </View>
        {props.children}
        <View style={styles.footer} fixed>
          <Text>{`${org.name} · ${number}`}</Text>
          <Text render={({ pageNumber, totalPages }) => fill(t.page, { page: pageNumber, pages: totalPages })} />
        </View>
      </Page>
    </Document>
  );
}

export function LineTable({ language, groups, priceLabel }: { language: AppLocale; groups: { name?: string; lines: ClientLine[] }[]; priceLabel?: string }) {
  const t = documentTexts[language];
  return (
    <View>
      <View style={styles.tableHead}>
        <Text style={styles.colDescription}>{t.description}</Text>
        <Text style={styles.colQty}>{t.quantity}</Text>
        <Text style={styles.colPrice}>{priceLabel ?? t.unitPrice}</Text>
        <Text style={styles.colAmount}>{t.amount}</Text>
      </View>
      {groups.map((group, g) => (
        <View key={g}>
          {group.name && (
            <Text style={styles.group} minPresenceAhead={30}>
              {group.name}
            </Text>
          )}
          {group.lines.map((line, i) => (
            <View key={i} style={styles.row} wrap={false}>
              <Text style={styles.colDescription}>{line.description}</Text>
              <Text style={styles.colQty}>{formatQty(line.qty, line.unit, language)}</Text>
              <Text style={styles.colPrice}>{formatUSD(line.unitPriceCents, language)}</Text>
              <Text style={styles.colAmount}>{formatUSD(line.amountCents, language)}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

export function Totals({ language, rows }: { language: AppLocale; rows: { label: string; cents: number; strong?: boolean }[] }) {
  return (
    <View style={styles.totals} wrap={false}>
      {rows.map((row) => (
        <View key={row.label} style={row.strong ? [styles.totalRow, styles.strongRow] : styles.totalRow}>
          <Text>{row.label}</Text>
          <Text>{formatUSD(row.cents, language)}</Text>
        </View>
      ))}
    </View>
  );
}

export function Terms({ language, terms }: { language: AppLocale; terms: string | null }) {
  if (!terms) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.label} minPresenceAhead={30}>
        {documentTexts[language].terms}
      </Text>
      <Text>{terms}</Text>
    </View>
  );
}

export function SignatureBlock({ language, signature }: { language: AppLocale; signature?: Signature }) {
  if (!signature) return null;
  const image = imageSource(signature.imagePng);
  return (
    <View style={styles.signature} wrap={false}>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- PDF image, not HTML */}
      {image && <Image src={image} style={styles.signatureImage} />}
      <Text>
        {fill(documentTexts[language].signedBy, { name: signature.name, date: formatDate(signature.signedAt, language) })}
      </Text>
    </View>
  );
}
