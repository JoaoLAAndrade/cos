"use server";

import type { ActionResult } from "@/lib/action-result";
import { acceptPortalOrder, declinePortalOrder } from "@/lib/portal/server";
import { submitBill, submitCompliance } from "@/lib/portal/uploads";
import { signWaiver } from "@/lib/portal/waivers";

export async function submitPortalBill(token: string, form: FormData): Promise<ActionResult> {
  return submitBill(token, form);
}

export async function submitPortalCompliance(token: string, form: FormData): Promise<ActionResult> {
  return submitCompliance(token, form);
}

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

export async function signPortalWaiver(
  token: string,
  waiverId: string,
  input: { signerName: string; signaturePng: string; signerAddress: string; consent: boolean; seen: string },
): Promise<ActionResult> {
  return signWaiver(token, waiverId, input);
}
