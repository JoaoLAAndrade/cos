import "server-only";
import type { ProposalSnapshot } from "@/lib/documents/snapshot";
import { renderProposalPdf } from "@/lib/pdf/render";
import { loadLogo, type SignableLink, storedSignedPdf } from "@/lib/signing/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { hashToken } from "@/lib/tokens";
import { isToken, proposalState } from "./rules";

export type Proposal = Database["public"]["Tables"]["proposals"]["Row"];

export const snapshotOf = (proposal: Pick<Proposal, "snapshot">) => proposal.snapshot as unknown as ProposalSnapshot;

export const pdfName = (proposal: Pick<Proposal, "number">) => `Proposal-${proposal.number}.pdf`;

/** The proposal of a public link, or null. The token is the only credential of the visitor. */
export async function findByToken(token: string): Promise<Proposal | null> {
  if (!isToken(token)) return null;
  const { data, error } = await createAdminSupabase()
    .from("proposals")
    .select("*")
    .eq("public_token_hash", hashToken(token))
    .maybeSingle();
  if (error) throw new Error(`proposal unavailable: ${error.message}`);
  return data;
}

export async function unsignedPdf(proposal: Proposal) {
  const snapshot = snapshotOf(proposal);
  return renderProposalPdf(snapshot, undefined, { logoImage: await loadLogo(snapshot) });
}

export function signedPdf(proposal: Proposal): Promise<Uint8Array> {
  const snapshot = snapshotOf(proposal);
  return storedSignedPdf(
    "proposal",
    proposal,
    async (signature) => renderProposalPdf(snapshot, signature, { logoImage: await loadLogo(snapshot) }),
    (path) =>
      createAdminSupabase()
        .from("proposals")
        .update({ signed_pdf_path: path })
        .eq("organization_id", proposal.organization_id)
        .eq("id", proposal.id)
        .is("signed_pdf_path", null),
  );
}

export async function signableProposal(token: string): Promise<SignableLink | null> {
  const row = await findByToken(token);
  return row && {
    type: "proposal",
    row,
    state: proposalState(row.status, row.expires_at),
    makeSignedPdf: () => signedPdf({ ...row, status: "accepted" }),
  };
}
