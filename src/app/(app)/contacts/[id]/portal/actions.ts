"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { canHavePortal } from "@/lib/portal/rules";
import { createServerSupabase } from "@/lib/supabase/server";
import { generateToken, hashToken } from "@/lib/tokens";
import { isUuid } from "@/lib/validation/crm";

const failed = (error: string) => ({ ok: false as const, error });

/** A contact of the active company, when the role manages portals. */
async function managed(contactId: string) {
  const membership = await getMembership();
  const denied = assertCapability(membership, "portal.manage");
  if (denied && !denied.ok) return failed(denied.error);
  if (!isUuid(contactId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("contacts").select("type").eq("organization_id", membership.orgId).eq("id", contactId).maybeSingle();
  if (error) return failed("generic");
  if (!data) return failed("notFound");
  return { ok: true as const, supabase, type: data.type };
}

/** The address is answered here and nowhere else: only the hash of the token is kept. */
export async function createPortalLink(contactId: string): Promise<ActionResult & { url?: string }> {
  const contact = await managed(contactId);
  if (!contact.ok) return contact;
  if (!canHavePortal(contact.type)) return failed("invalidInput");
  const token = generateToken();
  const { error } = await contact.supabase.rpc("issue_portal_link", { p_contact: contactId, p_token_hash: hashToken(token) });
  if (error) return failed("generic");
  revalidatePath(`/contacts/${contactId}`);
  return { ok: true, url: `${(await headers()).get("origin") ?? ""}/v/${token}` };
}

export async function revokePortalLink(contactId: string): Promise<ActionResult> {
  const contact = await managed(contactId);
  if (!contact.ok) return contact;
  const { error } = await contact.supabase.rpc("revoke_portal_link", { p_contact: contactId });
  if (error) return failed("generic");
  revalidatePath(`/contacts/${contactId}`);
  return { ok: true };
}
