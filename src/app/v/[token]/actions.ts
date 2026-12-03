"use server";

import type { ActionResult } from "@/lib/action-result";
import { acceptPortalOrder, declinePortalOrder } from "@/lib/portal/server";

export async function acceptPortalOrderAction(
  token: string,
  poId: string,
  input: { signerName: string; signaturePng: string; consent: boolean },
): Promise<ActionResult> {
  return acceptPortalOrder(token, poId, input);
}

export async function declinePortalOrderAction(token: string, poId: string, input: { signerName: string; reason: string }): Promise<ActionResult> {
  return declinePortalOrder(token, poId, input);
}
