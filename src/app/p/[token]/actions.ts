"use server";

import type { ActionResult } from "@/lib/action-result";
import { signableProposal } from "@/lib/proposals/server";
import { acceptByLink, declineByLink } from "@/lib/signing/server";

export async function acceptProposalAction(
  token: string,
  input: { signerName: string; signaturePng: string; consent: boolean },
): Promise<ActionResult> {
  return acceptByLink(token, input, () => signableProposal(token));
}

export async function declineProposalAction(token: string, input: { signerName: string; reason: string }): Promise<ActionResult> {
  return declineByLink(token, input, () => signableProposal(token));
}
