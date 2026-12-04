"use client";

import { useTranslations } from "next-intl";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { saveJobWaiverDetails } from "../actions";
import { type WaiverDetails, WaiverDetailsFields } from "../waiver-details-fields";

export function WaiverDetailsForm({ jobId, values }: { jobId: string; values: WaiverDetails }) {
  const t = useTranslations("jobs");
  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium">{t("waiverDetails.title")}</summary>
      <div className="mt-4">
        <SettingsForm action={saveJobWaiverDetails.bind(null, jobId)} errors="jobs.errors" success={t("saved")}>
          {(pending) => (
            <>
              <WaiverDetailsFields values={values} />
              <Button type="submit" variant="outline" disabled={pending}>
                {t("waiverDetails.save")}
              </Button>
            </>
          )}
        </SettingsForm>
      </div>
    </details>
  );
}
