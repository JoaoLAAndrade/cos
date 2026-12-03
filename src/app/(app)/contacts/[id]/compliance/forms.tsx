"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Field } from "@/components/form-fields";
import { PhotoPicker } from "@/components/photo-picker";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { UploadError, uploadComplianceFile } from "@/lib/files/upload";
import { COI_COVERAGES, parseComplianceForm, TAX_CLASSIFICATIONS, TIN_TYPES } from "@/lib/validation/compliance";
import { addComplianceDocument, complianceFileUrl, reviewComplianceDocument } from "./actions";

const ERRORS = "contacts.compliance.errors";

type AddProps = { orgId: string; contactId: string; today: string };

function AddForm({ orgId, contactId, today, kind, children }: AddProps & { kind: "w9" | "coi"; children: React.ReactNode }) {
  const t = useTranslations("contacts.compliance");
  const [files, setFiles] = useState<File[]>([]);
  // A new key empties the fields after saving.
  const [saved, setSaved] = useState(0);
  const title = t(kind === "w9" ? "addW9" : "addCoi");

  async function submit(form: FormData) {
    form.set("kind", kind);
    // Checked before anything leaves the browser: a full TIN typed by mistake is never sent.
    const parsed = parseComplianceForm(form);
    if (!parsed.ok) return parsed;
    const [file] = files;
    if (!file) return { ok: false as const, error: "fileRequired" };
    try {
      form.set("storagePath", await uploadComplianceFile({ orgId, contactId, file }));
    } catch (error) {
      return { ok: false as const, error: error instanceof UploadError ? error.message : "uploadFailed" };
    }
    const result = await addComplianceDocument(contactId, form);
    if (result.ok) {
      setFiles([]);
      setSaved((n) => n + 1);
    }
    return result;
  }

  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">{title}</summary>
      <div role="form" aria-label={title} className="pt-4">
        <SettingsForm key={saved} action={(_, form) => submit(form)} errors={ERRORS} className="flex flex-col gap-3">
          {(pending) => (
            <>
              {children}
              <Field id={`${kind}-receivedOn`} label={t("receivedOn")}>
                <Input id={`${kind}-receivedOn`} name="receivedOn" type="date" defaultValue={today} required />
              </Field>
              <PhotoPicker label={t("file")} files={files} onChange={setFiles} accept="application/pdf,image/jpeg,image/png" disabled={pending} />
              <Button type="submit" disabled={pending} className="h-10">
                {pending ? t("saving") : t(kind === "w9" ? "saveW9" : "saveCoi")}
              </Button>
            </>
          )}
        </SettingsForm>
      </div>
    </details>
  );
}

export function AddW9Form(props: AddProps) {
  const t = useTranslations("contacts.compliance");
  return (
    <AddForm {...props} kind="w9">
      <Field id="legalName" label={t("legalName")}>
        <Input id="legalName" name="legalName" maxLength={200} required />
      </Field>
      <Field id="businessName" label={t("businessName")}>
        <Input id="businessName" name="businessName" maxLength={200} />
      </Field>
      <Field id="taxClassification" label={t("taxClassification")}>
        <NativeSelect id="taxClassification" name="taxClassification" defaultValue="individual">
          {TAX_CLASSIFICATIONS.map((value) => (
            <option key={value} value={value}>
              {t(`classifications.${value}`)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="tinType" label={t("tinType")}>
        <NativeSelect id="tinType" name="tinType" defaultValue="ssn">
          {TIN_TYPES.map((value) => (
            <option key={value} value={value}>
              {t(`tinTypes.${value}`)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="tinLast4" label={t("tinLast4")}>
        {/* No maxLength: it would cut five digits down to four without a word. */}
        <Input id="tinLast4" name="tinLast4" inputMode="numeric" autoComplete="off" required aria-describedby="tinHelp" />
        <p id="tinHelp" className="text-sm text-muted-foreground">
          {t("tinHelp")}
        </p>
      </Field>
      <Field id="signedOn" label={t("signedOn")}>
        <Input id="signedOn" name="signedOn" type="date" />
      </Field>
    </AddForm>
  );
}

export function AddCoiForm(props: AddProps) {
  const t = useTranslations("contacts.compliance");
  return (
    <AddForm {...props} kind="coi">
      <Field id="coverage" label={t("coverage")}>
        <NativeSelect id="coverage" name="coverage" defaultValue="general_liability">
          {COI_COVERAGES.map((value) => (
            <option key={value} value={value}>
              {t(`coverages.${value}`)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="expiresOn" label={t("expiresOn")}>
        <Input id="expiresOn" name="expiresOn" type="date" required />
      </Field>
      <Field id="insurer" label={t("insurer")}>
        <Input id="insurer" name="insurer" maxLength={200} />
      </Field>
      <Field id="policyNumber" label={t("policyNumber")}>
        <Input id="policyNumber" name="policyNumber" maxLength={100} />
      </Field>
      <Field id="limit" label={t("limit")}>
        <Input id="limit" name="limit" inputMode="decimal" />
      </Field>
    </AddForm>
  );
}

export function OpenFileButton({ id }: { id: string }) {
  const t = useTranslations("contacts.compliance");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function open() {
    // Opened now, while the tap still counts: a phone blocks a window opened after waiting.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    start(async () => {
      const result = await complianceFileUrl(id);
      setError(result.ok ? null : result.error);
      if (!result.ok) tab?.close();
      else if (tab) tab.location.href = result.url;
      else window.location.href = result.url;
    });
  }

  return (
    <div className="flex flex-col gap-1">
      <Button type="button" variant="outline" size="sm" className="self-start" disabled={pending} onClick={open}>
        {t("open")}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${error}`)}
        </p>
      )}
    </div>
  );
}

export function ReviewForms({ id, status }: { id: string; status: "pending_review" | "accepted" | "rejected" }) {
  const t = useTranslations("contacts.compliance");
  return (
    <>
      {status !== "accepted" && (
        <SettingsForm action={() => reviewComplianceDocument(id, "accepted")} errors={ERRORS} className="flex flex-col items-start gap-1">
          {(pending) => (
            <Button type="submit" size="sm" disabled={pending}>
              {t("accept")}
            </Button>
          )}
        </SettingsForm>
      )}
      {status !== "rejected" && (
        <details>
          <summary className="cursor-pointer text-sm underline">{t("reject")}</summary>
          <SettingsForm action={(_, form) => reviewComplianceDocument(id, "rejected", String(form.get("reason") ?? ""))} errors={ERRORS} className="flex flex-col items-start gap-2 pt-2">
            {(pending) => (
              <>
                <Field id={`reason-${id}`} label={t("reason")}>
                  <Input id={`reason-${id}`} name="reason" maxLength={500} />
                </Field>
                <Button type="submit" variant="destructive" size="sm" disabled={pending}>
                  {t("confirmReject")}
                </Button>
              </>
            )}
          </SettingsForm>
        </details>
      )}
    </>
  );
}
