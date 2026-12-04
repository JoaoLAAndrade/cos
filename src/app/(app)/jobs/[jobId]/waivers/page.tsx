import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { formatDate, formatUSD } from "@/lib/format";
import { fillGaWaiver } from "@/lib/lien-waivers/fill";
import { waiverFieldsOf } from "@/lib/lien-waivers/outgoing";
import { parseLocale } from "@/lib/locale";
import { createServerSupabase } from "@/lib/supabase/server";
import { getJob } from "../get-job";
import { DeleteWaiverForm, SignWaiverForm, WaiverDraftForm } from "./waiver-forms";

export default async function WaiversPage({ params }: PageProps<"/jobs/[jobId]/waivers">) {
  const job = await getJob((await params).jobId);
  const { orgId, role } = await requireCapability("waivers.outgoing.prepare");
  const t = await getTranslations("waivers");
  const locale = parseLocale(await getLocale());
  const supabase = await createServerSupabase();
  const waivers = await supabase.from("lien_waivers").select("*")
    .eq("organization_id", orgId).eq("job_id", job.id).eq("direction", "outgoing").order("created_at", { ascending: false });
  if (waivers.error) throw new Error(`waivers unavailable: ${waivers.error.message}`);
  const signs = can(role, "waivers.outgoing.sign");

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">{t("outgoing")}</h2>
      <p className="text-sm text-muted-foreground">{t("help")}</p>
      {waivers.data.length === 0 && <p className="text-sm">{t("none")}</p>}
      {waivers.data.map((waiver) => {
        const draft = waiver.status === "draft";
        // The words that will be signed, with the blanks still open for the day and the signer.
        const preview = draft ? fillGaWaiver(waiver.form, waiverFieldsOf(waiver, "", "")) : null;
        return (
          <section key={waiver.id} id={`waiver-${waiver.id}`} data-testid="waiver" className="flex flex-col gap-3 rounded-lg border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{t(`forms.${waiver.form}`)}</span>
              <Badge variant="secondary" data-testid="waiver-status">{t(`statuses.${waiver.status}`)}</Badge>
              <span className="ml-auto font-medium tabular-nums">{formatUSD(waiver.amount_cents, locale)}</span>
            </div>
            <p className="text-sm break-words text-muted-foreground">
              {waiver.contractor_name}
              {waiver.through_date && ` · ${t("through", { date: formatDate(waiver.through_date, locale) })}`}
            </p>
            {waiver.status === "signed" && (
              <>
                <p className="text-sm break-words">{t("signedBy", { name: waiver.signer_name ?? "", date: formatDate(waiver.signed_at!, locale) })}</p>
                <Button asChild variant="outline" size="sm" className="self-start">
                  <a href={`/api/documents/lien-waiver/${waiver.id}/pdf`}>{t("download")}</a>
                </Button>
              </>
            )}
            {preview && (
              <>
                <WaiverDraftForm id={waiver.id} waiver={waiver} />
                <details>
                  <summary className="w-fit cursor-pointer py-1 text-sm underline">{t("preview")}</summary>
                  <div lang="en" data-testid="waiver-text" className="flex flex-col gap-2 pt-2 text-sm break-words">
                    <p className="font-semibold">{preview.title}</p>
                    {preview.paragraphs.map((paragraph, i) => (
                      <p key={i} className="whitespace-pre-line">{paragraph}</p>
                    ))}
                    <p className="font-semibold whitespace-pre-line">{preview.notice}</p>
                  </div>
                </details>
                {signs ? <SignWaiverForm id={waiver.id} version={waiver.updated_at} signerName="" /> : <p className="text-sm text-muted-foreground">{t("ownerSigns")}</p>}
                <DeleteWaiverForm id={waiver.id} />
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
