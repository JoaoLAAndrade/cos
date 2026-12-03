"use client";

import { useTranslations } from "next-intl";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { createEstimate, startVersion } from "./actions";

export function CreateEstimateForm({ jobId }: { jobId: string }) {
  const t = useTranslations("estimates");
  return (
    <SettingsForm action={createEstimate.bind(null, jobId)} errors="estimates.errors" className="flex flex-col items-start gap-2">
      {(pending) => (
        <Button type="submit" disabled={pending} className="h-10">
          {t("create")}
        </Button>
      )}
    </SettingsForm>
  );
}

export function NewVersionForm({ jobId, estimateId }: { jobId: string; estimateId: string }) {
  const t = useTranslations("estimates");
  return (
    <SettingsForm action={startVersion.bind(null, jobId, estimateId)} errors="estimates.errors" className="flex flex-col items-start gap-1">
      {(pending) => (
        <>
          <Button type="submit" variant="outline" disabled={pending}>
            {t("newVersion")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("newVersionHelp")}</p>
        </>
      )}
    </SettingsForm>
  );
}
