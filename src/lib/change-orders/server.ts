import "server-only";
import type { ChangeOrderSnapshot } from "@/lib/documents/snapshot";
import { renderChangeOrderPdf } from "@/lib/pdf/render";
import { isToken, proposalState } from "@/lib/proposals/rules";
import { loadLogo, type SignableLink, storedSignedPdf } from "@/lib/signing/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { hashToken } from "@/lib/tokens";

export type ChangeOrder = Database["public"]["Tables"]["change_orders"]["Row"];

/** Only for a change order that was sent: a draft has no snapshot. */
export const snapshotOf = (order: Pick<ChangeOrder, "snapshot">) => order.snapshot as unknown as ChangeOrderSnapshot;

export const pdfName = (order: Pick<ChangeOrder, "number">) => `Change-Order-${order.number}.pdf`;

export const orderState = (order: Pick<ChangeOrder, "status" | "expires_at">) =>
  order.status === "draft" ? "draft" : proposalState(order.status, order.expires_at ?? "");

/** The change order of a public link, or null. The token is the only credential of the visitor. */
export async function findByToken(token: string): Promise<ChangeOrder | null> {
  if (!isToken(token)) return null;
  const { data, error } = await createAdminSupabase()
    .from("change_orders")
    .select("*")
    .eq("public_token_hash", hashToken(token))
    .maybeSingle();
  if (error) throw new Error(`change order unavailable: ${error.message}`);
  return data;
}

export async function unsignedPdf(order: ChangeOrder) {
  const snapshot = snapshotOf(order);
  return renderChangeOrderPdf(snapshot, undefined, { logoImage: await loadLogo(snapshot) });
}

export function signedPdf(order: ChangeOrder): Promise<Uint8Array> {
  const snapshot = snapshotOf(order);
  return storedSignedPdf(
    "change_order",
    order,
    async (signature) => renderChangeOrderPdf(snapshot, signature, { logoImage: await loadLogo(snapshot) }),
    (path) =>
      createAdminSupabase()
        .from("change_orders")
        .update({ signed_pdf_path: path })
        .eq("organization_id", order.organization_id)
        .eq("id", order.id)
        .is("signed_pdf_path", null),
  );
}

export async function signableChangeOrder(token: string): Promise<SignableLink | null> {
  const row = await findByToken(token);
  const state = row && orderState(row);
  if (!row || !state || state === "draft") return null;
  return { type: "change_order", row, state, makeSignedPdf: () => signedPdf({ ...row, status: "accepted" }) };
}
