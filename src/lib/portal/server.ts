// Portal of a sub or vendor: no sign-in, the token is the only credential.
// Whatever is read or written here is filtered by the company and the contact of
// the link, never by something the visitor typed alone.
import "server-only";
import { randomUUID } from "node:crypto";
import type { ActionResult } from "@/lib/action-result";
import { isToken, parseAccept, parseDecline } from "@/lib/proposals/rules";
import type { PurchaseOrder } from "@/lib/purchasing/server";
import { statusOf, visitor } from "@/lib/signing/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { hashToken } from "@/lib/tokens";
import { isUuid } from "@/lib/validation/crm";
import { PORTAL_ORDER_STATUSES } from "./rules";

export type PortalSession = { orgId: string; contactId: string; linkId: string };

/** Unknown, revoked and expired links all give null. The database judges, with its own clock. */
export async function resolvePortal(token: string): Promise<PortalSession | null> {
  if (!isToken(token)) return null;
  const { data, error } = await createAdminSupabase().rpc("resolve_portal_link", { p_token_hash: hashToken(token) });
  if (error) throw new Error(`portal unavailable: ${error.message}`);
  return data as PortalSession | null;
}

/** An order of the contact of the link that the portal shows, or null. */
export async function portalOrder({ orgId, contactId }: PortalSession, poId: string): Promise<PurchaseOrder | null> {
  if (!isUuid(poId)) return null;
  const { data, error } = await createAdminSupabase()
    .from("purchase_orders")
    .select("*")
    .eq("organization_id", orgId)
    .eq("contact_id", contactId)
    .eq("id", poId)
    .in("status", [...PORTAL_ORDER_STATUSES])
    .maybeSingle();
  if (error) throw new Error(`order unavailable: ${error.message}`);
  return data;
}

/** What the home of the portal shows. Columns are named one by one: notes and reasons written by the office stay inside. */
export async function portalView(orgId: string, contactId: string) {
  const admin = createAdminSupabase();
  const [org, contact, orders, bills, tasks, waivers] = await Promise.all([
    admin.from("organizations").select("name, logo_path").eq("id", orgId).single(),
    admin.from("contacts").select("name").eq("organization_id", orgId).eq("id", contactId).single(),
    admin
      .from("purchase_orders")
      .select("id, job_id, number, kind, status, snapshot")
      .eq("organization_id", orgId)
      .eq("contact_id", contactId)
      .in("status", [...PORTAL_ORDER_STATUSES])
      .order("created_at", { ascending: false }),
    admin
      .from("bills")
      .select("id, vendor_ref, bill_date, amount_cents, paid_cents, status, jobs(name)")
      .eq("organization_id", orgId)
      .eq("contact_id", contactId)
      .order("bill_date", { ascending: false }),
    admin
      .from("tasks")
      .select("id, title, status, start_on, due_on, jobs(name, address_line1, address_line2, city, state, zip)")
      .eq("organization_id", orgId)
      .eq("assignee_contact_id", contactId)
      .order("due_on", { ascending: true, nullsFirst: false }),
    admin
      .from("lien_waivers")
      .select("id, form, amount_cents, through_date, jobs(name)")
      .eq("organization_id", orgId)
      .eq("contact_id", contactId)
      .eq("direction", "incoming")
      .eq("status", "requested")
      .order("created_at", { ascending: false }),
  ]);
  const error = org.error ?? contact.error ?? orders.error ?? bills.error ?? tasks.error ?? waivers.error;
  if (error) throw new Error(`portal unavailable: ${error.message}`);
  return { org: org.data!, contact: contact.data!, orders: orders.data!, bills: bills.data!, tasks: tasks.data!, waivers: waivers.data! };
}

const failed = (error: string): ActionResult => ({ ok: false, error });

export async function acceptPortalOrder(token: string, poId: string, input: unknown): Promise<ActionResult> {
  const parsed = parseAccept(input);
  if (!parsed.ok) return failed(parsed.error);
  const session = await resolvePortal(token);
  const order = session && (await portalOrder(session, poId));
  if (!session || !order) return failed("invalidLink");
  // Checked before the upload, so a dead button cannot fill the storage.
  if (order.status !== "sent") return failed("alreadyAccepted");

  const admin = createAdminSupabase();
  const bucket = admin.storage.from("signatures");
  const path = `${session.orgId}/${order.job_id}/po-${order.number}-${randomUUID()}.png`;
  if ((await bucket.upload(path, parsed.image, { contentType: "image/png" })).error) return failed("generic");
  const { data, error } = await admin.rpc("accept_purchase_order", {
    p_po: order.id,
    p_contact: session.contactId,
    p_signer_name: parsed.signerName,
    p_signature_path: path,
    ...(await visitor()),
  });
  // The file stays on an error: the answer may have been lost after the signature was saved.
  if (error) return failed("generic");
  if (statusOf(data) === "accepted") return { ok: true };
  await bucket.remove([path]);
  return failed(statusOf(data) === "already_accepted" ? "alreadyAccepted" : "invalidLink");
}

export async function declinePortalOrder(token: string, poId: string, input: unknown): Promise<ActionResult> {
  const parsed = parseDecline(input);
  if (!parsed.ok) return failed(parsed.error);
  const session = await resolvePortal(token);
  const order = session && (await portalOrder(session, poId));
  if (!session || !order) return failed("invalidLink");
  const { data, error } = await createAdminSupabase().rpc("decline_purchase_order", {
    p_po: order.id,
    p_contact: session.contactId,
    p_signer_name: parsed.signerName,
    p_reason: parsed.reason,
    ...(await visitor()),
  });
  if (error) return failed("generic");
  const status = statusOf(data);
  return status === "declined" || status === "already_declined" ? { ok: true } : failed("invalidLink");
}
