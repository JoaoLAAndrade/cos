import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProposalSnapshot } from "@/lib/documents/snapshot";
import { renderProposalPdf } from "@/lib/pdf/render";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { hashToken } from "@/lib/tokens";
import { isToken } from "./rules";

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

/** The company logo as it is now. A replaced logo no longer exists, so a document may have none. */
export async function loadLogo(snapshot: ProposalSnapshot): Promise<Uint8Array | undefined> {
  if (!snapshot.org.logoPath) return undefined;
  const { data } = await createAdminSupabase().storage.from("logos").download(snapshot.org.logoPath);
  return data ? new Uint8Array(await data.arrayBuffer()) : undefined;
}

export async function unsignedPdf(proposal: Proposal) {
  const snapshot = snapshotOf(proposal);
  return renderProposalPdf(snapshot, undefined, { logoImage: await loadLogo(snapshot) });
}

async function download(admin: SupabaseClient<Database>, bucket: string, path: string): Promise<Uint8Array> {
  const { data, error } = await admin.storage.from(bucket).download(path);
  if (error) throw new Error(`file unavailable: ${error.message}`);
  return new Uint8Array(await data.arrayBuffer());
}

/**
 * The signed PDF of an accepted proposal. It is made and stored once; if that
 * failed right after the signature, the next download makes it.
 * The caller has already checked who is asking.
 */
export async function signedPdf(proposal: Proposal): Promise<Uint8Array> {
  const admin = createAdminSupabase();
  if (proposal.signed_pdf_path) return download(admin, "documents", proposal.signed_pdf_path);

  const signature = await admin
    .from("signatures")
    .select("signer_name, signature_path, signed_at")
    .eq("organization_id", proposal.organization_id)
    .eq("document_type", "proposal")
    .eq("document_id", proposal.id)
    .eq("action", "accepted")
    .single();
  if (signature.error) throw new Error(`signature unavailable: ${signature.error.message}`);

  const snapshot = snapshotOf(proposal);
  const bytes = await renderProposalPdf(
    snapshot,
    {
      name: signature.data.signer_name,
      signedAt: signature.data.signed_at,
      imagePng: await download(admin, "signatures", signature.data.signature_path!),
    },
    { logoImage: await loadLogo(snapshot) },
  );

  const path = `${proposal.organization_id}/${proposal.job_id}/proposal-${proposal.number}.pdf`;
  const uploaded = await admin.storage.from("documents").upload(path, Buffer.from(bytes), { contentType: "application/pdf" });
  // An existing file wins: a signed document is never overwritten.
  if (uploaded.error && !/exists|duplicate/i.test(uploaded.error.message)) {
    throw new Error(`signed document not stored: ${uploaded.error.message}`);
  }
  const stored = uploaded.error ? await download(admin, "documents", path) : bytes;
  const saved = await admin
    .from("proposals")
    .update({ signed_pdf_path: path })
    .eq("organization_id", proposal.organization_id)
    .eq("id", proposal.id)
    .is("signed_pdf_path", null);
  if (saved.error) throw new Error(`signed document not recorded: ${saved.error.message}`);
  return stored;
}

export function pdfResponse(bytes: Uint8Array, name: string) {
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
