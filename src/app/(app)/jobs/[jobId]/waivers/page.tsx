import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { getSignedUrl } from "@/lib/files/server";
import { formatDate, formatUSD } from "@/lib/format";
import { fillGaWaiver } from "@/lib/lien-waivers/fill";
import { officeBlanks } from "@/lib/lien-waivers/incoming";
import { waiverFieldsOf } from "@/lib/lien-waivers/outgoing";
import type { Waiver } from "@/lib/lien-waivers/server";
import { type AppLocale, parseLocale } from "@/lib/locale";
import { createServerSupabase } from "@/lib/supabase/server";
import { getJob } from "../get-job";
import { DeleteWaiverForm, PaperWaiverForm, SignWaiverForm, WaiverDraftForm } from "./waiver-forms";

export default async function WaiversPage({ params }: PageProps<"/jobs/[jobId]/waivers">) {
  const job = await getJob((await params).jobId);
  const { orgId, role } = await requireCapability("waivers.incoming.read");
  const t = await getTranslations("waivers");
  const locale = parseLocale(await getLocale());
  const supabase = await createServerSupabase();
  const waivers = await supabase.from("lien_waivers").select("*, contacts(name), files(storage_path)")
    .eq("organization_id", orgId).eq("job_id", job.id).order("created_at", { ascending: false });
  if (waivers.error) throw new Error(`waivers unavailable: ${waivers.error.message}`);
  const prepares = can(role, "waivers.outgoing.prepare");
  const signs = can(role, "waivers.outgoing.sign");
  const manages = can(role, "waivers.incoming.manage");
  const outgoing = waivers.data.filter((w) => w.direction === "outgoing");
  const incoming = waivers.data.filter((w) => w.direction === "incoming");
  const scans = new Map(
    await Promise.all(incoming.filter((w) => w.files).map(async (w) => [w.id, await getSignedUrl(w.files!.storage_path)] as const)),
  );

  return (
    <div className="flex flex-col gap-4">
      {prepares && (
        <>
          <h2 className="text-lg font-semibold">{t("outgoing")}</h2>
          <p className="text-sm text-muted-foreground">{t("help")}</p>
          {outgoing.length === 0 && <p className="text-sm">{t("none")}</p>}
          {outgoing.map((waiver) => (
            <section key={waiver.id} id={`waiver-${waiver.id}`} data-testid="waiver" className="flex flex-col gap-3 rounded-lg border p-3">
              <Heading waiver={waiver} locale={locale} />
              <p className="text-sm break-words text-muted-foreground">
                {waiver.contractor_name}
                {waiver.through_date && ` · ${t("through", { date: formatDate(waiver.through_date, locale) })}`}
              </p>
              {waiver.status === "signed" && <Signed waiver={waiver} locale={locale} />}
              {waiver.status === "draft" && (
                <>
                  <WaiverDraftForm id={waiver.id} waiver={waiver} />
                  <Preview waiver={waiver} />
                  {signs ? <SignWaiverForm id={waiver.id} version={waiver.updated_at} signerName="" /> : <p className="text-sm text-muted-foreground">{t("ownerSigns")}</p>}
                  <DeleteWaiverForm id={waiver.id} />
                </>
              )}
            </section>
          ))}
        </>
      )}

      <h2 className="text-lg font-semibold">{t("incoming")}</h2>
      <p className="text-sm text-muted-foreground">{t("incomingHelp")}</p>
      {incoming.length === 0 && <p className="text-sm">{t("noneIncoming")}</p>}
      {incoming.map((waiver) => (
        <section key={waiver.id} id={`waiver-${waiver.id}`} data-testid="incoming-waiver" className="flex flex-col gap-3 rounded-lg border p-3">
          <Heading waiver={waiver} locale={locale} />
          <p className="text-sm break-words text-muted-foreground">
            {waiver.contacts?.name}
            {waiver.through_date && ` · ${t("through", { date: formatDate(waiver.through_date, locale) })}`}
          </p>
          {waiver.status === "signed" &&
            (waiver.upload_file_id ? (
              <>
                <p className="text-sm">{t("signedPaper", { date: formatDate(waiver.signed_at!, locale) })}</p>
                <Button asChild variant="outline" size="sm" className="self-start">
                  <a href={scans.get(waiver.id)} target="_blank" rel="noreferrer">{t("paper.view")}</a>
                </Button>
              </>
            ) : (
              <Signed waiver={waiver} locale={locale} />
            ))}
          {waiver.status === "requested" && (
            <>
              {officeBlanks(waiver).length > 0 && <p className="text-sm text-destructive">{t("incomplete")}</p>}
              <Preview waiver={waiver} />
              {manages && (
                <>
                  <details>
                    <summary className="w-fit cursor-pointer py-1 text-sm underline">{t("editDetails")}</summary>
                    <div className="pt-2">
                      <WaiverDraftForm id={waiver.id} waiver={waiver} saveLabel={t("saveRequest")} />
                    </div>
                  </details>
                  <PaperWaiverForm id={waiver.id} orgId={orgId} jobId={job.id} />
                </>
              )}
            </>
          )}
        </section>
      ))}
    </div>
  );
}

async function Heading({ waiver, locale }: { waiver: Waiver; locale: AppLocale }) {
  const t = await getTranslations("waivers");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-medium">{t(`forms.${waiver.form}`)}</span>
      <Badge variant="secondary" data-testid="waiver-status">{t(`statuses.${waiver.status}`)}</Badge>
      <span className="ml-auto font-medium tabular-nums">{formatUSD(waiver.amount_cents, locale)}</span>
    </div>
  );
}

/** Signed in the app: there is a PDF. */
async function Signed({ waiver, locale }: { waiver: Waiver; locale: AppLocale }) {
  const t = await getTranslations("waivers");
  return (
    <>
      <p className="text-sm break-words">{t("signedBy", { name: waiver.signer_name ?? "", date: formatDate(waiver.signed_at!, locale) })}</p>
      <Button asChild variant="outline" size="sm" className="self-start">
        <a href={`/api/documents/lien-waiver/${waiver.id}/pdf`}>{t("download")}</a>
      </Button>
    </>
  );
}

/** The words that will be signed, with the blanks still open for the day and the signer. */
async function Preview({ waiver }: { waiver: Waiver }) {
  const t = await getTranslations("waivers");
  const text = fillGaWaiver(waiver.form, waiverFieldsOf(waiver, "", ""));
  return (
    <details>
      <summary className="w-fit cursor-pointer py-1 text-sm underline">{t("preview")}</summary>
      <div lang="en" data-testid="waiver-text" className="flex flex-col gap-2 pt-2 text-sm break-words">
        <p className="font-semibold">{text.title}</p>
        {text.paragraphs.map((paragraph, i) => (
          <p key={i} className="whitespace-pre-line">{paragraph}</p>
        ))}
        <p className="font-semibold whitespace-pre-line">{text.notice}</p>
      </div>
    </details>
  );
}
