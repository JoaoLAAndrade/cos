// The signature of the other public documents, with the words of an order.
import type { AppLocale } from "@/lib/locale";
import { documentTexts } from "@/lib/pdf/layout";
import { SignForm } from "../../p/[token]/sign-form";
import { acceptPortalOrderAction, declinePortalOrderAction } from "./actions";

export function PoAcceptForm({ token, poId, language, pdfHref }: { token: string; poId: string; language: AppLocale; pdfHref: string }) {
  const t = documentTexts[language];
  const { alreadyAccepted, ...order } = t.portal.order;
  return (
    <SignForm
      pdfHref={pdfHref}
      texts={{ ...t.public, ...order, errors: { ...t.public.errors, alreadyAccepted } }}
      accept={acceptPortalOrderAction.bind(null, token, poId)}
      decline={declinePortalOrderAction.bind(null, token, poId)}
    />
  );
}
