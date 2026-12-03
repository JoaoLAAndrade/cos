import type { Metadata } from "next";
import { documentMetadata, InvalidLink, Notice, PublicDocument } from "@/components/public-document";
import { findByToken, orderState, snapshotOf } from "@/lib/change-orders/server";
import { DEFAULT_LOCALE, parseLocale } from "@/lib/locale";
import { documentTexts } from "@/lib/pdf/layout";
import { SignForm } from "../../p/[token]/sign-form";
import { acceptChangeOrderAction, declineChangeOrderAction } from "./actions";

export async function generateMetadata({ params }: PageProps<"/co/[token]">): Promise<Metadata> {
  const order = await findByToken((await params).token);
  const t = documentTexts[parseLocale(order?.language ?? DEFAULT_LOCALE)];
  const snapshot = order?.snapshot ? snapshotOf(order) : null;
  return documentMetadata(snapshot ? `${t.changeOrderTitle} ${snapshot.number} · ${snapshot.org.name}` : t.changeOrderTitle, snapshot?.org.name);
}

export default async function PublicChangeOrderPage({ params }: PageProps<"/co/[token]">) {
  const { token } = await params;
  const order = await findByToken(token);
  const state = order && orderState(order);
  if (!order || (state !== "open" && state !== "accepted" && state !== "declined")) return <InvalidLink />;

  const s = snapshotOf(order);
  const t = documentTexts[s.language];
  const texts = { ...t.public, ...t.publicChangeOrder, errors: { ...t.public.errors, ...t.publicChangeOrder.errors } };
  const pdfHref = `/co/${token}/pdf`;
  const download = (
    <a href={pdfHref} className="w-fit font-medium underline">
      {texts.downloadPdf}
    </a>
  );

  return (
    <PublicDocument
      snapshot={s}
      title={t.changeOrderTitle}
      description={s.description}
      groups={[{ lines: s.looseLines }]}
      totalTestId="change-order-total"
      notice={
        state === "accepted" ? (
          <Notice title={texts.acceptedTitle}>
            <p className="text-sm">{texts.acceptedHelp}</p>
            {download}
          </Notice>
        ) : state === "declined" ? (
          <Notice title={texts.declinedTitle}>
            <p className="text-sm">{texts.declinedHelp}</p>
          </Notice>
        ) : null
      }
    >
      {state === "open" && (
        <>
          {download}
          <SignForm
            pdfHref={pdfHref}
            texts={texts}
            accept={acceptChangeOrderAction.bind(null, token)}
            decline={declineChangeOrderAction.bind(null, token)}
          />
        </>
      )}
    </PublicDocument>
  );
}
