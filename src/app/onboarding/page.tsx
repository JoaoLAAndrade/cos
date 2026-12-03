import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/auth/action-form";
import { AuthCard } from "@/components/auth/auth-card";
import { listOrgIds, requireUser } from "@/lib/auth/active-org";
import { createCompany } from "./actions";

export default async function OnboardingPage() {
  const { userId } = await requireUser();
  if ((await listOrgIds(userId)).length > 0) redirect("/");
  const t = await getTranslations("auth");

  return (
    <AuthCard title={t("onboardingTitle")} description={t("onboardingHelp")}>
      <ActionForm
        action={createCompany}
        submitLabel={t("createCompany")}
        fields={[{ name: "name", label: t("companyName"), autoComplete: "organization" }]}
      />
    </AuthCard>
  );
}
