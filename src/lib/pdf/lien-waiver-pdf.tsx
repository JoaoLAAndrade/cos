// The Georgia statutory lien waiver: only the words of the law and the filled
// blanks, in English, in at least 12 point type (O.C.G.A. § 44-14-366).
import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { FilledWaiver } from "../lien-waivers/fill";
import { GA_SEAL_PARAGRAPH } from "../lien-waivers/ga-forms";
import { imageSource } from "./layout";

const styles = StyleSheet.create({
  page: { paddingVertical: 36, paddingHorizontal: 48, fontFamily: "Helvetica", fontSize: 12, color: "#000000" },
  title: { fontFamily: "Helvetica-Bold", textAlign: "center", marginBottom: 10, paddingHorizontal: 24 },
  paragraph: { marginBottom: 5 },
  signature: { marginTop: 4 },
  right: { alignSelf: "flex-end", alignItems: "flex-end", maxWidth: "75%" },
  image: { width: 160, height: 40, objectFit: "contain" },
  witness: { marginTop: 4, maxWidth: "75%" },
  notice: { fontFamily: "Helvetica-Bold", marginTop: 10 },
});

export function LienWaiverPdf({ doc, imagePng }: { doc: FilledWaiver; imagePng?: Uint8Array }) {
  const seal = doc.paragraphs.indexOf(GA_SEAL_PARAGRAPH);
  const image = imageSource(imagePng);
  return (
    <Document title={doc.title} language="en">
      <Page size="LETTER" style={styles.page}>
        <Text style={styles.title}>{doc.title}</Text>
        {doc.paragraphs.slice(0, seal).map((paragraph, i) => (
          <Text key={i} style={styles.paragraph}>
            {paragraph}
          </Text>
        ))}
        {/* one block: the NOTICE never goes to a page without the signature */}
        <View style={styles.signature} wrap={false}>
          <View style={styles.right}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- PDF image, not HTML */}
            {image && <Image src={image} style={styles.image} />}
            <Text>{doc.paragraphs[seal]}</Text>
            <Text>{doc.paragraphs[seal + 1]}</Text>
          </View>
          <View style={styles.witness}>
            {doc.paragraphs.slice(seal + 2).map((paragraph, i) => (
              <Text key={i}>{paragraph}</Text>
            ))}
          </View>
          <Text style={styles.notice}>{doc.notice}</Text>
        </View>
      </Page>
    </Document>
  );
}
