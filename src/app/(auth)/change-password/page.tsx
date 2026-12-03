import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/auth/action-form";
import { AuthCard } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { getSessionUser } from "@/lib/auth/session";
import { changePassword, signOut } from "../actions";

// Does not use requireUser: that would redirect here forever.
export default async function ChangePasswordPage() {
  if (!(await getSessionUser())) redirect("/login");
  const t = await getTranslations("auth");

  return (
    <AuthCard title={t("changePasswordTitle")} description={t("changePasswordHelp")}>
      <ActionForm
        action={changePassword}
        submitLabel={t("savePassword")}
        fields={[
          { name: "password", label: t("newPassword"), type: "password", autoComplete: "new-password" },
          { name: "confirm", label: t("confirmPassword"), type: "password", autoComplete: "new-password" },
        ]}
      />
      <form action={signOut} className="mt-2">
        <Button type="submit" variant="ghost" className="w-full">
          {t("signOut")}
        </Button>
      </form>
    </AuthCard>
  );
}
