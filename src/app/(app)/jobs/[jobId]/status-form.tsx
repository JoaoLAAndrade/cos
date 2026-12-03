"use client";

import { useTranslations } from "next-intl";
import { Field } from "@/components/form-fields";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import type { Database } from "@/lib/supabase/database.types";
import { JOB_STATUSES } from "@/lib/validation/crm";
import { saveJobStatus } from "../actions";

type Props = { jobId: string; status: Database["public"]["Enums"]["job_status"] };

export function StatusForm({ jobId, status }: Props) {
  const t = useTranslations("jobs");
  return (
    <SettingsForm action={saveJobStatus.bind(null, jobId)} errors="jobs.errors" success={t("saved")}>
      {(pending) => (
        <>
          <Field id="status" label={t("status")}>
            <NativeSelect id="status" name="status" defaultValue={status}>
              {JOB_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {t(`statuses.${value}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Button type="submit" variant="outline" disabled={pending}>
            {t("changeStatus")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}
