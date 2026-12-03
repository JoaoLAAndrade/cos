import type { Metadata } from "next";
import { documentMetadata, InvalidLink, Notice, PublicDocument } from "@/components/public-document";
import { formatUSD } from "@/lib/format";
import { depositAmount } from "@/lib/invoicing/calc";
import { DEFAULT_LOCALE, parseLocale } from "@/lib/locale";
import { documentTexts, fill } from "@/lib/pdf/layout";
import { proposalState } from "@/lib/proposals/rules";
import { findByToken, snapshotOf } from "@/lib/proposals/server";
import { acceptProposalAction, declineProposalAction } from "./actions";
import { SignForm } from "./sign-form";

export async function generateMetadata({ params }: PageProps<"/p/[token]">): Promise<Metadata> {
  const proposal = await findByToken((await params).token);
  const t = documentTexts[parseLocale(proposal?.language ?? DEFAULT_LOCALE)];
  const snapshot = proposal && snapshotOf(proposal);
  return documentMetadata(snapshot ? `${t.proposalTitle} ${snapshot.number} · ${snapshot.org.name}` : t.proposalTitle, snapshot?.org.name);
}

export default async function PublicProposalPage({ params }: PageProps<"/p/[token]">) {
  const { token } = await params;
  const proposal = await findByToken(token);
  const state = proposal ? proposalState(proposal.status, proposal.expires_at) : null;
  if (!proposal || state === "revoked" || state === "expired") return <InvalidLink />;

  const s = snapshotOf(proposal);
  const t = documentTexts[s.language];
  const pdfHref = `/p/${token}/pdf`;
  const download = (
    <a href={pdfHref} className="w-fit font-medium underline">
      {t.public.downloadPdf}
    </a>
  );

  return (
    <PublicDocument
      snapshot={s}
      title={t.proposalTitle}
      groups={[
        ...s.areas,
        ...(s.looseLines.length ? [{ name: s.areas.length ? t.otherItems : undefined, lines: s.looseLines }] : []),
      ]}
      totalTestId="proposal-total"
      notice={
        state === "accepted" ? (
          <Notice title={t.public.acceptedTitle}>
            <p className="text-sm">{t.public.acceptedHelp}</p>
            {download}
          </Notice>
        ) : state === "declined" ? (
          <Notice title={t.public.declinedTitle}>
            <p className="text-sm">{t.public.declinedHelp}</p>
          </Notice>
        ) : null
      }
      extraTotal={
        s.depositBp > 0 && (
          <div className="flex justify-between gap-3 pt-2">
            <dt>{fill(t.depositDue, { percent: s.depositBp / 100 })}</dt>
            <dd className="font-semibold">{formatUSD(depositAmount(s.totals.totalCents, s.depositBp), s.language)}</dd>
          </div>
        )
      }
    >
      {state === "open" && (
        <>
          {download}
          <SignForm
            pdfHref={pdfHref}
            texts={t.public}
            accept={acceptProposalAction.bind(null, token)}
            decline={declineProposalAction.bind(null, token)}
          />
        </>
      )}
    </PublicDocument>
  );
}
