import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/auth/action-form";
import { AuthCard } from "@/components/auth/auth-card";
import { getSessionUser } from "@/lib/auth/session";
import { signIn } from "../actions";

export default async function LoginPage() {
  if (await getSessionUser()) redirect("/");
  const t = await getTranslations("auth");

  return (
    <AuthCard title={t("title")}>
      <ActionForm
        action={signIn}
        submitLabel={t("signIn")}
        fields={[
          { name: "email", label: t("email"), type: "email", autoComplete: "email" },
          { name: "password", label: t("password"), type: "password", autoComplete: "current-password" },
        ]}
      />
    </AuthCard>
  );
}
