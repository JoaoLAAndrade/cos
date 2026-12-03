"use client";

import { useTranslations } from "next-intl";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { LOCALES } from "@/lib/locale";
import { bpToPercent, TIMEZONES } from "@/lib/settings/org";
import type { Database } from "@/lib/supabase/database.types";
import { saveSettings, uploadLogo } from "./actions";

type Organization = Database["public"]["Tables"]["organizations"]["Row"];

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

export function CompanyForm({ org }: { org: Organization }) {
  const t = useTranslations("settings");
  const languages = useTranslations("common.languages");
  const text = (name: string, value: string | null, extra: React.ComponentProps<"input"> = {}) => (
    <Field id={name} label={t(name)}>
      <Input id={name} name={name} defaultValue={value ?? ""} {...extra} />
    </Field>
  );

  return (
    <SettingsForm action={saveSettings} success={t("saved")}>
      {(pending) => (
        <>
          {text("name", org.name, { required: true })}
          {text("address", org.address)}
          {text("phone", org.phone, { type: "tel" })}
          {text("licenseNumber", org.license_number)}
          <Field id="timezone" label={t("timezone")}>
            <NativeSelect id="timezone" name="timezone" defaultValue={org.timezone}>
              {TIMEZONES.map((zone) => (
                <option key={zone}>{zone}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="documentLanguage" label={t("documentLanguage")}>
            <NativeSelect id="documentLanguage" name="documentLanguage" defaultValue={org.document_language}>
              {LOCALES.map((locale) => (
                <option key={locale} value={locale}>
                  {languages(locale)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Label className="flex items-center gap-2">
            <input type="checkbox" name="salesTaxEnabled" defaultChecked={org.sales_tax_enabled} className="size-5" />
            {t("salesTaxEnabled")}
          </Label>
          {text("salesTaxPercent", bpToPercent(org.sales_tax_bp), { inputMode: "decimal", required: true })}
          {text("depositPercent", bpToPercent(org.default_deposit_bp), { inputMode: "decimal", required: true })}
          {text("proposalValidDays", String(org.proposal_valid_days), { inputMode: "numeric", required: true })}
          <Field id="proposalTerms" label={t("proposalTerms")}>
            <Textarea id="proposalTerms" name="proposalTerms" rows={6} defaultValue={org.proposal_terms ?? ""} />
          </Field>
          <Field id="paymentInstructions" label={t("paymentInstructions")}>
            <Textarea id="paymentInstructions" name="paymentInstructions" rows={4} maxLength={5000} defaultValue={org.payment_instructions ?? ""} />
          </Field>
          <p className="text-sm text-muted-foreground">{t("paymentInstructionsHelp")}</p>
          <Button type="submit" disabled={pending}>
            {t("save")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}

export function LogoForm({ logoUrl }: { logoUrl: string | null }) {
  const t = useTranslations("settings");
  return (
    <SettingsForm action={uploadLogo} success={t("saved")}>
      {(pending) => (
        <>
          {logoUrl && (
            // A short-lived signed link: the image optimizer would only cache a dead URL.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt={t("logo")} className="max-h-20 max-w-48 self-start object-contain" />
          )}
          <Field id="logo" label={t("logoFile")}>
            <Input id="logo" name="logo" type="file" accept="image/png,image/jpeg" />
          </Field>
          <p className="text-sm text-muted-foreground">{t("logoHelp")}</p>
          <Button type="submit" variant="outline" disabled={pending}>
            {t("uploadLogo")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}
