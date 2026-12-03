"use client";

import { useTranslations } from "next-intl";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { AppRole } from "@/lib/auth/members";
import { changeMemberRole, resetMemberPassword, submitNewMember } from "./actions";

function RoleOptions({ roles }: { roles: AppRole[] }) {
  const t = useTranslations("settings.roles");
  return roles.map((role) => (
    <option key={role} value={role}>
      {t(role)}
    </option>
  ));
}

export function AddMemberForm({ roles }: { roles: AppRole[] }) {
  const t = useTranslations("settings");
  return (
    <SettingsForm action={submitNewMember}>
      {(pending) => (
        <>
          <div className="flex flex-col gap-2">
            <Label htmlFor="fullName">{t("fullName")}</Label>
            <Input id="fullName" name="fullName" autoComplete="off" required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">{t("email")}</Label>
            <Input id="email" name="email" type="email" autoComplete="off" required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="role">{t("newMemberRole")}</Label>
            <NativeSelect id="role" name="role" defaultValue="admin">
              <RoleOptions roles={roles} />
            </NativeSelect>
          </div>
          <Button type="submit" disabled={pending}>
            {t("addMember")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}

export function MemberControls({ userId, role, roles, canReset }: { userId: string; role: AppRole; roles: AppRole[]; canReset: boolean }) {
  const t = useTranslations("settings");
  return (
    <div className="flex flex-col gap-2">
      <SettingsForm
        action={(_, form) => changeMemberRole(userId, String(form.get("role")) as AppRole)}
        success={t("saved")}
        className="flex flex-wrap items-center gap-2"
      >
        {(pending) => (
          <>
            {/* The key re-reads the stored role after a change. */}
            <NativeSelect key={role} name="role" aria-label={t("role")} defaultValue={role} className="w-auto flex-1">
              {/* A role no longer handed out is still shown as the current one. */}
              <RoleOptions roles={roles.includes(role) ? roles : [role, ...roles]} />
            </NativeSelect>
            <Button type="submit" variant="outline" disabled={pending}>
              {t("changeRole")}
            </Button>
          </>
        )}
      </SettingsForm>
      {canReset && (
        <SettingsForm action={() => resetMemberPassword(userId)}>
          {(pending) => (
            <Button type="submit" variant="ghost" disabled={pending} className="self-start">
              {t("resetPassword")}
            </Button>
          )}
        </SettingsForm>
      )}
    </div>
  );
}
