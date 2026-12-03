"use server";

// Public actions: no sign-in. The token of the link is the only credential, and
// nothing about the company or the database goes back to the visitor.
import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import type { ActionResult } from "@/lib/action-result";
import { clientIp, parseAccept, parseDecline, proposalState } from "@/lib/proposals/rules";
import { findByToken, signedPdf } from "@/lib/proposals/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { hashToken } from "@/lib/tokens";

const failed = (error: string): ActionResult => ({ ok: false, error });

async function visitor() {
  const list = await headers();
  // The database accepts null for both; the generated types do not say so.
  return { p_ip: clientIp(list.get("x-forwarded-for")) as string, p_user_agent: list.get("user-agent")?.slice(0, 500) as string };
}

const statusOf = (data: unknown) => (data as { status?: string } | null)?.status;

export async function acceptProposalAction(
  token: string,
  input: { signerName: string; signaturePng: string; consent: boolean },
): Promise<ActionResult> {
  const parsed = parseAccept(input);
  if (!parsed.ok) return failed(parsed.error);
  const proposal = await findByToken(token);
  if (!proposal) return failed("invalidLink");
  const state = proposalState(proposal.status, proposal.expires_at);
  if (state === "accepted") return failed("alreadyAccepted");
  // Checked before the upload, so a dead link cannot fill the storage.
  if (state !== "open") return failed("invalidLink");

  const admin = createAdminSupabase();
  // A new name per attempt: of two clicks, only the file of the one that counts stays.
  const path = `${proposal.organization_id}/${proposal.job_id}/proposal-${proposal.number}-${randomUUID()}.png`;
  const bucket = admin.storage.from("signatures");
  if ((await bucket.upload(path, parsed.image, { contentType: "image/png" })).error) return failed("generic");

  const { data, error } = await admin.rpc("accept_proposal", {
    p_token_hash: hashToken(token),
    p_signer_name: parsed.signerName,
    p_signature_path: path,
    ...(await visitor()),
  });
  // The file stays on an error: the answer may have been lost after the signature was saved.
  if (error) return failed("generic");
  if (statusOf(data) !== "accepted") {
    await bucket.remove([path]);
    return failed(statusOf(data) === "already_accepted" ? "alreadyAccepted" : "invalidLink");
  }

  try {
    await signedPdf({ ...proposal, status: "accepted" });
  } catch (cause) {
    // The acceptance is already saved; the PDF is made again on the first download.
    console.error("signed proposal PDF", cause);
  }
  return { ok: true };
}

export async function declineProposalAction(token: string, input: { signerName: string; reason: string }): Promise<ActionResult> {
  const parsed = parseDecline(input);
  if (!parsed.ok) return failed(parsed.error);
  if (!(await findByToken(token))) return failed("invalidLink");
  const { data, error } = await createAdminSupabase().rpc("decline_proposal", {
    p_token_hash: hashToken(token),
    p_signer_name: parsed.signerName,
    p_reason: parsed.reason,
    ...(await visitor()),
  });
  if (error) return failed("generic");
  const status = statusOf(data);
  return status === "declined" || status === "already_declined" ? { ok: true } : failed("invalidLink");
}
