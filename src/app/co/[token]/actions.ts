"use server";

import type { ActionResult } from "@/lib/action-result";
import { signableChangeOrder } from "@/lib/change-orders/server";
import { acceptByLink, declineByLink } from "@/lib/signing/server";

export async function acceptChangeOrderAction(
  token: string,
  input: { signerName: string; signaturePng: string; consent: boolean },
): Promise<ActionResult> {
  return acceptByLink(token, input, () => signableChangeOrder(token));
}

export async function declineChangeOrderAction(token: string, input: { signerName: string; reason: string }): Promise<ActionResult> {
  return declineByLink(token, input, () => signableChangeOrder(token));
}
