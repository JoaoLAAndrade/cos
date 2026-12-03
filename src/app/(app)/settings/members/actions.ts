"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership, type Membership } from "@/lib/auth/active-org";
import { type AppRole, APP_ROLES, assignableRoles, canManageMember, parseNewMember } from "@/lib/auth/members";
import { generateTempPassword } from "@/lib/auth/temp-password";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

type PasswordResult = ActionResult & { tempPassword?: string };

const failed = (error: string): ActionResult => ({ ok: false, error });

/** The caller, only if they may manage members of the active company. */
async function manager(): Promise<Membership | null> {
  const membership = await getMembership();
  return assertCapability(membership, "company.manage") ? null : membership;
}

export async function addMember(input: { email: string; fullName: string; role: AppRole }): Promise<PasswordResult> {
  const caller = await manager();
  if (!caller) return failed("forbidden");
  const parsed = parseNewMember(input);
  if (!parsed.ok) return failed(parsed.error);
  const { email, fullName, role } = parsed.member;
  if (!assignableRoles(caller.role).includes(role)) return failed("forbidden");

  const admin = createAdminSupabase();
  const tempPassword = generateTempPassword();
  const created = await admin.auth.admin.createUser({ email, password: tempPassword, email_confirm: true });
  if (created.error) {
    if (created.error.code === "email_exists") return failed("emailTaken");
    console.error("addMember: create user failed", created.error.status, created.error.code, created.error.message);
    return failed("generic");
  }
  const userId = created.data.user.id;

  const profile = await admin
    .from("profiles")
    .update({ full_name: fullName, must_change_password: true })
    .eq("id", userId)
    .select("id");
  let joined = !profile.error && profile.data.length > 0;
  if (!joined) console.error("addMember: profile update failed", profile.error?.code, profile.error?.message);
  if (joined) {
    // As the caller, so row level security has the last word on who joins and with which role.
    const supabase = await createServerSupabase();
    const inserted = await supabase.from("memberships").insert({ user_id: userId, organization_id: caller.orgId, role });
    joined = !inserted.error;
    if (inserted.error) console.error("addMember: membership insert failed", inserted.error.code, inserted.error.message);
  }
  if (!joined) {
    // Half a member would block this email for good.
    await admin.auth.admin.deleteUser(userId);
    return failed("generic");
  }
  revalidatePath("/settings/members");
  return { ok: true, tempPassword };
}

export async function resetMemberPassword(userId: string): Promise<PasswordResult> {
  const caller = await manager();
  if (!caller || userId === caller.userId) return failed("forbidden");

  const admin = createAdminSupabase();
  const memberships = await admin.from("memberships").select("organization_id, role").eq("user_id", userId);
  if (memberships.error) return failed("generic");
  const target = memberships.data.find((m) => m.organization_id === caller.orgId);
  if (!target || !canManageMember(caller.role, target.role)) return failed("forbidden");
  // A password opens every company the person belongs to, not only this one.
  if (memberships.data.length > 1) return failed("sharedAccount");

  // Flag first: a temporary password must never exist without the obligation to replace it.
  const flagged = await admin.from("profiles").update({ must_change_password: true }).eq("id", userId);
  if (flagged.error) return failed("generic");
  const tempPassword = generateTempPassword();
  const updated = await admin.auth.admin.updateUserById(userId, { password: tempPassword });
  if (updated.error) return failed("generic");
  return { ok: true, tempPassword };
}

export async function changeMemberRole(userId: string, role: AppRole): Promise<ActionResult> {
  const caller = await manager();
  if (!caller) return failed("forbidden");
  if (!APP_ROLES.includes(role)) return failed("invalidInput");
  if (!assignableRoles(caller.role).includes(role)) return failed("forbidden");

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("memberships")
    .update({ role })
    .eq("organization_id", caller.orgId)
    .eq("user_id", userId)
    .select("id");
  if (error) return failed(error.message.includes("last_owner") ? "lastOwner" : "generic");
  // Row level security hides what the caller may not change (an admin and an owner).
  if (data.length === 0) return failed("forbidden");
  revalidatePath("/settings", "layout");
  return { ok: true };
}

export async function submitNewMember(_: PasswordResult | null, form: FormData): Promise<PasswordResult> {
  return addMember({
    email: String(form.get("email") ?? ""),
    fullName: String(form.get("fullName") ?? ""),
    role: String(form.get("role") ?? "") as AppRole,
  });
}
