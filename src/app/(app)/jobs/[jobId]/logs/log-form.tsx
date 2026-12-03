"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Field } from "@/components/form-fields";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { UploadError, uploadJobFile } from "@/lib/files/upload";
import { parseDailyLog } from "@/lib/validation/daily-log";
import { createDailyLog, deleteDailyLog, updateDailyLog } from "./actions";

type Log = { id: string; logDate: string; body: string };
type Props = { orgId: string; jobId: string; today: string; log?: Log };

/** Writes a new log, or changes `log`. Photos are added in both cases. */
export function LogForm({ orgId, jobId, today, log }: Props) {
  const t = useTranslations("dailyLogs");
  const router = useRouter();
  // A phone camera returns one shot at a time, so each pick adds to the list.
  const [photos, setPhotos] = useState<File[]>([]);
  // A new key empties the fields after saving.
  const [saved, setSaved] = useState(0);
  const prefix = log?.id ?? "new";

  async function submit(form: FormData) {
    const parsed = parseDailyLog({ logDate: String(form.get("logDate") ?? ""), body: String(form.get("body") ?? "") });
    if (!parsed.ok) return parsed;
    let id = log?.id;
    if (!id) {
      const created = await createDailyLog(jobId, parsed.input);
      if (!created.ok) return created;
      id = created.id!;
    } else {
      const updated = await updateDailyLog(id, parsed.input);
      if (!updated.ok) return updated;
    }
    const left = [...photos];
    try {
      while (left.length) {
        await uploadJobFile({ orgId, jobId, file: left[0], dailyLogId: id });
        left.shift();
      }
    } catch (error) {
      // A new log is saved whole or not at all, so trying again does not repeat it.
      if (!log) await deleteDailyLog(id);
      else setPhotos(left);
      router.refresh();
      return { ok: false as const, error: error instanceof UploadError ? error.message : "uploadFailed" };
    }
    setPhotos([]);
    if (!log) setSaved((n) => n + 1);
    router.refresh();
    return { ok: true as const };
  }

  return (
    <SettingsForm key={saved} action={(_, form) => submit(form)} errors="dailyLogs.errors" className="flex flex-col gap-3">
      {(pending) => (
        <>
          <Field id={`${prefix}-date`} label={t("date")}>
            <Input id={`${prefix}-date`} name="logDate" type="date" defaultValue={log?.logDate ?? today} required />
          </Field>
          <Field id={`${prefix}-body`} label={t("body")}>
            <Textarea id={`${prefix}-body`} name="body" defaultValue={log?.body} maxLength={5000} rows={4} required />
          </Field>
          <Field id={`${prefix}-photos`} label={t("addPhotos")}>
            <Input
              id={`${prefix}-photos`}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              disabled={pending}
              onChange={(event) => {
                const picked = Array.from(event.target.files ?? []);
                setPhotos((current) => [...current, ...picked]);
                event.target.value = "";
              }}
            />
          </Field>
          {photos.length > 0 && (
            <ul className="flex flex-col gap-1">
              {photos.map((photo, index) => (
                <li key={index} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">{photo.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => setPhotos((current) => current.filter((_, i) => i !== index))}
                  >
                    {t("removePhoto")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <Button type="submit" disabled={pending} className="h-10">
            {pending ? t("saving") : log ? t("saveChanges") : t("save")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}

export function DeleteLogForm({ id }: { id: string }) {
  const t = useTranslations("dailyLogs");
  return (
    <SettingsForm action={() => deleteDailyLog(id)} errors="dailyLogs.errors" className="flex flex-col items-end gap-1">
      {(pending) => (
        <Button type="submit" variant="ghost" size="sm" disabled={pending}>
          {t("delete")}
        </Button>
      )}
    </SettingsForm>
  );
}
