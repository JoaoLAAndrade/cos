import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import type { AppRole } from "@/lib/auth/members";
import { can } from "@/lib/auth/permissions";
import { payBlockReason } from "@/lib/compliance/status";
import { formatDate, formatUSD } from "@/lib/format";
import type { AppLocale } from "@/lib/locale";
import { todayIn } from "@/lib/proposals/rules";
import { createServerSupabase } from "@/lib/supabase/server";
import { ComplianceBadges } from "./badges";
import { type ListedDoc, listComplianceDocs } from "./data";
import { AddCoiForm, AddW9Form, OpenFileButton, ReviewForms } from "./forms";

type Props = { orgId: string; role: AppRole; contact: { id: string; type: string } };

export async function ComplianceSection({ orgId, role, contact }: Props) {
  if (!can(role, "coi.read")) return null;
  const docs = await listComplianceDocs(orgId, role, contact.id);
  if (contact.type !== "sub" && contact.type !== "vendor" && !docs.length) return null;

  const seesW9 = can(role, "w9.manage");
  const manages = can(role, "coi.manage");
  const today = todayIn("America/New_York", new Date());
  const t = await getTranslations("contacts.compliance");
  const locale = (await getLocale()) as AppLocale;

  // The database decides whether a payment may go out; who cannot read W-9s only gets its yes or no.
  let blocked: string | null = null;
  if (contact.type === "sub") {
    const supabase = await createServerSupabase();
    const { data: payable, error } = await supabase.rpc("sub_payable_on", { p_contact: contact.id, p_date: today });
    if (error) throw new Error(`payment status unavailable: ${error.message}`);
    if (!payable) {
      const reason = payBlockReason(contact, docs, today);
      if (seesW9) blocked = t(`blocked.${reason ?? "coi_expired"}`);
      // Without W-9 rows only the insurance can be judged here.
      else blocked = payBlockReason(contact, [...docs, { contact_id: contact.id, kind: "w9", status: "accepted", coverage: null, expires_on: null }], today) ? t("blocked.coi_expired") : t("blocked.ask");
    }
  }

  const details = (doc: ListedDoc) =>
    doc.kind === "w9"
      ? [
          doc.legal_name,
          doc.business_name,
          doc.tax_classification && t(`classifications.${doc.tax_classification}`),
          doc.tin_type && `${t(`tinTypes.${doc.tin_type}`)} •••• ${doc.tin_last4}`,
        ]
      : [doc.insurer, doc.policy_number, doc.limit_cents && formatUSD(doc.limit_cents, locale)];

  return (
    <section className="flex flex-col gap-3 border-t pt-4">
      <h2 className="text-lg font-semibold">{t(seesW9 ? "title" : "coiTitle")}</h2>
      {blocked && (
        <div role="alert" data-testid="pay-block" className="rounded-lg border border-destructive bg-destructive/10 p-3 text-destructive">
          <p className="font-semibold">{t("blocked.title")}</p>
          <p className="text-sm">{blocked}</p>
        </div>
      )}
      <ComplianceBadges contact={contact} docs={docs} role={role} today={today} />
      {docs.length === 0 ? (
        <p className="text-muted-foreground">{t("none")}</p>
      ) : (
        <ul data-testid="compliance-docs" className="flex flex-col gap-2">
          {docs.map((doc) => (
            <li key={doc.id} className="flex flex-col gap-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{doc.kind === "w9" ? "W-9" : `COI · ${t(`coverages.${doc.coverage!}`)}`}</span>
                <Badge variant={doc.status === "rejected" ? "destructive" : "secondary"}>{t(`statuses.${doc.status}`)}</Badge>
              </div>
              <p className="text-sm break-words">{details(doc).filter(Boolean).join(" · ")}</p>
              <p className="text-sm text-muted-foreground">
                {doc.expires_on && (
                  <span className={doc.expires_on < today ? "font-medium text-destructive" : undefined}>
                    {t("expires", { date: formatDate(doc.expires_on, locale) })} ·{" "}
                  </span>
                )}
                {t("received", { date: formatDate(doc.received_on, locale) })}
              </p>
              {doc.rejection_reason && <p className="text-sm break-words text-destructive">{doc.rejection_reason}</p>}
              {manages && (
                <div className="flex flex-col gap-2">
                  <OpenFileButton id={doc.id} />
                  <ReviewForms id={doc.id} status={doc.status} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {seesW9 && <AddW9Form orgId={orgId} contactId={contact.id} today={today} />}
      {manages && <AddCoiForm orgId={orgId} contactId={contact.id} today={today} />}
    </section>
  );
}
