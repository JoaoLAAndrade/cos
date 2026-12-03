"use client";

import { useTranslations } from "next-intl";
import { AddressFields, Field, TextField } from "@/components/form-fields";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { Database } from "@/lib/supabase/database.types";
import { CONTACT_TYPES } from "@/lib/validation/crm";
import { addContact, saveContact } from "./actions";

type Contact = Database["public"]["Tables"]["contacts"]["Row"];

export function ContactForm({ contact }: { contact?: Contact }) {
  const t = useTranslations("contacts");
  return (
    <SettingsForm
      action={contact ? saveContact.bind(null, contact.id) : addContact}
      errors="contacts.errors"
      success={t("saved")}
    >
      {(pending) => (
        <>
          <Field id="type" label={t("type")}>
            <NativeSelect id="type" name="type" defaultValue={contact?.type ?? "lead"}>
              {CONTACT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`types.${type}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <TextField name="name" label={t("name")} defaultValue={contact?.name} required />
          <TextField name="companyName" label={t("companyName")} defaultValue={contact?.company_name} />
          <TextField name="email" label={t("email")} defaultValue={contact?.email} type="email" />
          <TextField name="phone" label={t("phone")} defaultValue={contact?.phone} type="tel" />
          <AddressFields values={contact} />
          <Field id="notes" label={t("notes")}>
            <Textarea id="notes" name="notes" rows={4} defaultValue={contact?.notes ?? ""} />
          </Field>
          <Button type="submit" disabled={pending}>
            {t(contact ? "save" : "create")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}
