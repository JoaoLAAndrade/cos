"use client";

import { useTranslations } from "next-intl";
import { Field } from "@/components/form-fields";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { editEntry } from "../actions";

/** New times for an entry, with the reason. The times are on the company's clock. */
export function EditEntryForm({ id, clockIn, clockOut }: { id: string; clockIn: string; clockOut: string }) {
  const t = useTranslations("time");
  const submit = (form: FormData) => {
    const text = (name: string) => String(form.get(name) ?? "");
    return editEntry(id, { clockIn: text("clockIn"), clockOut: text("clockOut"), reason: text("reason") });
  };

  return (
    <SettingsForm action={(_, form) => submit(form)} errors="time.errors" className="flex flex-col gap-3">
      {(pending) => (
        <>
          <Field id={`${id}-in`} label={t("clockInAt")}>
            <Input id={`${id}-in`} name="clockIn" type="datetime-local" defaultValue={clockIn} required />
          </Field>
          <Field id={`${id}-out`} label={t("clockOutAt")}>
            <Input id={`${id}-out`} name="clockOut" type="datetime-local" defaultValue={clockOut} required={clockOut !== ""} />
          </Field>
          <Field id={`${id}-reason`} label={t("reason")}>
            <Input id={`${id}-reason`} name="reason" maxLength={500} />
          </Field>
          <Button type="submit" disabled={pending} className="h-10">
            {pending ? t("saving") : t("save")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}
