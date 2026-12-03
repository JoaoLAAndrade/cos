import "server-only";
import { renderPurchaseOrderPdf, type Signature } from "@/lib/pdf/render";
import { loadLogo } from "@/lib/signing/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import type { PurchaseOrderSnapshot } from "./snapshot";

export type PurchaseOrder = Database["public"]["Tables"]["purchase_orders"]["Row"];

/** Only for an order that was sent: a draft has no snapshot. */
export const snapshotOf = (order: Pick<PurchaseOrder, "snapshot">) => order.snapshot as unknown as PurchaseOrderSnapshot;

export const pdfName = (order: Pick<PurchaseOrder, "number">) => `${order.number}.pdf`;

/** The bucket of signatures is closed to po.read, so the server reads it: the caller has already checked who is asking. */
async function signatureOf(order: PurchaseOrder): Promise<Signature | undefined> {
  if (!order.accepted_at) return undefined;
  const admin = createAdminSupabase();
  const found = await admin
    .from("signatures")
    .select("signer_name, signature_path, signed_at")
    .eq("organization_id", order.organization_id)
    .eq("document_type", "purchase_order")
    .eq("document_id", order.id)
    .eq("action", "accepted")
    .single();
  if (found.error) throw new Error(`signature unavailable: ${found.error.message}`);
  const image = await admin.storage.from("signatures").download(found.data.signature_path!);
  if (image.error) throw new Error(`signature unavailable: ${image.error.message}`);
  return { name: found.data.signer_name, signedAt: found.data.signed_at, imagePng: new Uint8Array(await image.data.arrayBuffer()) };
}

/** The document as sent, with the vendor's signature once accepted. */
export async function purchaseOrderPdf(order: PurchaseOrder) {
  const snapshot = snapshotOf(order);
  return renderPurchaseOrderPdf(snapshot, await signatureOf(order), { logoImage: await loadLogo(snapshot) });
}
