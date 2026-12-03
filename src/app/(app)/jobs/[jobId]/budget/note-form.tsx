"use client";

import { useTranslations } from "next-intl";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { saveBudgetNote } from "./actions";

export function NoteForm({ lineId, notes }: { lineId: string; notes: string | null }) {
  const t = useTranslations("jobs.budget");
  return (
    <details>
      <summary className="w-fit cursor-pointer py-1 text-sm underline">{t("notes")}</summary>
      <SettingsForm action={saveBudgetNote.bind(null, lineId)} errors="jobs.budget" success={t("saved")} className="flex flex-col items-start gap-2 pt-2">
        {(pending) => (
          <>
            <Textarea name="notes" aria-label={t("notes")} defaultValue={notes ?? ""} maxLength={2000} />
            <Button type="submit" size="sm" disabled={pending}>
              {t("saveNotes")}
            </Button>
          </>
        )}
      </SettingsForm>
    </details>
  );
}
