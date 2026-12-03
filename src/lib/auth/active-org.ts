import "server-only";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { createServerSupabase } from "@/lib/supabase/server";
import type { AppRole } from "./members";
import { assertCapability, can, type Capability } from "./permissions";
import { pickActiveOrg } from "./pick-org";
import { requireUser } from "./session";

export { assertCapability, requireUser };

export const ORG_COOKIE = "cos_org";

export async function listOrgIds(userId: string): Promise<string[]> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("memberships")
    .select("organization_id")
    // RLS also shows colleagues' memberships, so filter by the user.
    .eq("user_id", userId)
    .order("created_at")
    .order("id");
  if (error) throw new Error(`memberships unavailable: ${error.message}`);
  return data.map((row) => row.organization_id);
}

export const getActiveOrgId = cache(async (): Promise<string> => {
  const { userId } = await requireUser();
  const store = await cookies();
  const orgId = pickActiveOrg(store.get(ORG_COOKIE)?.value, await listOrgIds(userId));
  if (!orgId) redirect("/onboarding");
  return orgId;
});

export type Membership = { orgId: string; userId: string; role: AppRole };

/** Who is asking, in which company, with which role. Check this before using the admin key. */
export const getMembership = cache(async (): Promise<Membership> => {
  const orgId = await getActiveOrgId();
  const { userId } = await requireUser();
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("memberships")
    .select("role")
    .eq("organization_id", orgId)
    .eq("user_id", userId)
    .single();
  if (error) throw new Error(`membership unavailable: ${error.message}`);
  return { orgId, userId, role: data.role };
});

/** For pages: the membership, or a 404 when the role lacks the capability. */
export async function requireCapability(cap: Capability): Promise<Membership> {
  const membership = await getMembership();
  if (!can(membership.role, cap)) notFound();
  return membership;
}
