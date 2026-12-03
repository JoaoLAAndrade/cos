import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { formatDate, formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { proposalState } from "@/lib/proposals/rules";
import { snapshotOf } from "@/lib/proposals/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { getJob } from "../get-job";
import { GenerateForm, RevokeForm } from "./proposal-forms";

export default async function ProposalPage({ params }: PageProps<"/jobs/[jobId]/proposal">) {
  const job = await getJob((await params).jobId);
  const { orgId, role } = await requireCapability("sales.read");
  const t = await getTranslations("proposals");
  const locale = parseLocale(await getLocale());
  const supabase = await createServerSupabase();

  const [estimates, proposals] = await Promise.all([
    supabase.from("estimates").select("id, number, version, status").eq("organization_id", orgId).eq("job_id", job.id)
      .order("version", { ascending: false }).order("created_at", { ascending: false }).limit(1),
    supabase.from("proposals").select("*").eq("organization_id", orgId).eq("job_id", job.id).order("created_at", { ascending: false }),
  ]);
  if (estimates.error) throw new Error(`estimate unavailable: ${estimates.error.message}`);
  if (proposals.error) throw new Error(`proposals unavailable: ${proposals.error.message}`);

  const signatures = await supabase
    .from("signatures")
    .select("document_id, signer_name, signed_at, decline_reason")
    .eq("organization_id", orgId)
    .eq("document_type", "proposal")
    .in("document_id", proposals.data.map(({ id }) => id));
  if (signatures.error) throw new Error(`signatures unavailable: ${signatures.error.message}`);

  const estimate = estimates.data[0];
  const sold = proposals.data.some(({ status }) => status === "accepted");
  const open = proposals.data.find((p) => proposalState(p.status, p.expires_at) === "open");
  const manages = can(role, "sales.write");

  return (
    <div className="flex flex-col gap-4">
      {!estimate && (
        <div className="flex flex-col items-start gap-3">
          <p className="text-muted-foreground">{t("needEstimate")}</p>
          <Button asChild variant="outline">
            <Link href={`/jobs/${job.id}/estimate`}>{t("goToEstimate")}</Link>
          </Button>
        </div>
      )}
      {estimate && !sold && (
        <section className="flex flex-col gap-3 rounded-lg border p-3">
          <p>{t("fromEstimate", { number: estimate.number, version: estimate.version })}</p>
          {open && open.estimate_id !== estimate.id && <p role="note" className="text-sm">{t("olderVersionOpen", { number: open.number })}</p>}
          {!manages ? (
            <p className="text-sm text-muted-foreground">{t("errors.forbidden")}</p>
          ) : estimate.status === "draft" || estimate.status === "sent" ? (
            <GenerateForm key={estimate.id} estimateId={estimate.id} again={proposals.data.length > 0} />
          ) : (
            <p className="text-sm text-muted-foreground">{t("errors.closedEstimate")}</p>
          )}
        </section>
      )}
      {estimate && proposals.data.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
      <ul className="flex flex-col gap-3">
        {proposals.data.map((proposal) => {
          const state = proposalState(proposal.status, proposal.expires_at);
          const snapshot = snapshotOf(proposal);
          const signature = signatures.data.find(({ document_id }) => document_id === proposal.id);
          return (
            <li key={proposal.id} aria-label={proposal.number} className="flex flex-col gap-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{proposal.number}</span>
                <Badge variant="secondary">{t(`statuses.${state}`)}</Badge>
                <span className="font-medium tabular-nums">{formatUSD(snapshot.totals.totalCents, locale)}</span>
              </div>
              <p className="text-sm text-muted-foreground">
                {t("dates", { issued: formatDate(snapshot.issuedOn, locale), valid: formatDate(snapshot.validUntil, locale) })}
                {" · "}
                {t(`languages.${snapshot.language}`)}
              </p>
              {signature && (
                <p className="text-sm">
                  {t(state === "declined" ? "declinedBy" : "signedBy", { name: signature.signer_name, date: formatDate(signature.signed_at, locale) })}
                </p>
              )}
              {signature?.decline_reason && <p className="text-sm break-words">{t("reason", { reason: signature.decline_reason })}</p>}
              <div className="flex flex-wrap items-start gap-2">
                <Button asChild size="sm" variant="outline">
                  <a href={`/api/documents/proposal/${proposal.id}/pdf`}>{t(state === "accepted" ? "downloadSigned" : "download")}</a>
                </Button>
                {manages && state === "open" && <RevokeForm id={proposal.id} />}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
