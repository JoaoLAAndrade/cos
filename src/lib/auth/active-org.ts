import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createServerSupabase } from "@/lib/supabase/server";
import { pickActiveOrg } from "./pick-org";
import { requireUser } from "./session";

export { requireUser };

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
