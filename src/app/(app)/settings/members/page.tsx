import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getMembership } from "@/lib/auth/active-org";
import { assignableRoles, canManageCompany, canManageMember } from "@/lib/auth/members";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { AddMemberForm, MemberControls } from "./member-forms";

export default async function MembersPage() {
  const { orgId, userId, role } = await getMembership();
  if (!canManageCompany(role)) redirect("/settings");
  const t = await getTranslations("settings");

  const supabase = await createServerSupabase();
  const [memberships, names] = await Promise.all([
    supabase.from("memberships").select("user_id, role").eq("organization_id", orgId).order("created_at").order("id"),
    supabase.rpc("member_names", { p_org: orgId }),
  ]);
  if (memberships.error) throw new Error(`memberships unavailable: ${memberships.error.message}`);
  if (names.error) throw new Error(`member names unavailable: ${names.error.message}`);
  const nameById = new Map(names.data.map((row) => [row.user_id, row.full_name]));

  // Emails live in Auth; only reached by owners and admins, and only for their own members.
  const admin = createAdminSupabase();
  const members = await Promise.all(
    memberships.data.map(async (m) => {
      const user = await admin.auth.admin.getUserById(m.user_id);
      return { ...m, name: nameById.get(m.user_id), email: user.data.user?.email ?? "" };
    }),
  );
  const roles = assignableRoles(role);

  return (
    <main className="flex w-full max-w-xl flex-col gap-6 p-4">
      <Link href="/settings" className="text-sm underline">
        {t("backToSettings")}
      </Link>
      <h1 className="text-2xl font-semibold">{t("members")}</h1>
      <ul className="flex flex-col gap-3">
        {members.map((member) => {
          const self = member.user_id === userId;
          // An admin cannot touch an owner.
          const manageable = canManageMember(role, member.role);
          return (
            <li key={member.user_id} className="flex flex-col gap-3 rounded-lg border p-3">
              <div className="min-w-0 break-words">
                <p className="font-medium">
                  {member.name || member.email}
                  {self && <span className="text-muted-foreground"> · {t("you")}</span>}
                </p>
                <p className="text-sm text-muted-foreground">{member.email}</p>
              </div>
              {manageable ? (
                <MemberControls userId={member.user_id} role={member.role} roles={roles} canReset={!self} />
              ) : (
                <p className="text-sm">{t(`roles.${member.role}`)}</p>
              )}
            </li>
          );
        })}
      </ul>
      <h2 className="text-lg font-medium">{t("addMember")}</h2>
      <AddMemberForm roles={roles} />
    </main>
  );
}
