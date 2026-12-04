"use client";

import { useTranslations } from "next-intl";
import { Field, TextField } from "@/components/form-fields";
import { Textarea } from "@/components/ui/textarea";

export type WaiverDetails = {
  property_city: string | null;
  property_county: string | null;
  property_owner_name: string | null;
  hired_by_name: string | null;
  property_legal_description: string | null;
};

/** What the Georgia lien waiver asks about the property. */
export function WaiverDetailsFields({ values }: { values?: WaiverDetails }) {
  const t = useTranslations("jobs.waiverDetails");
  return (
    <>
      <p className="text-sm text-muted-foreground">{t("hint")}</p>
      <TextField name="propertyCity" label={t("city")} defaultValue={values?.property_city} maxLength={100} />
      <TextField name="propertyCounty" label={t("county")} defaultValue={values?.property_county} maxLength={100} />
      <TextField name="propertyOwnerName" label={t("owner")} defaultValue={values?.property_owner_name} maxLength={200} />
      <TextField name="hiredByName" label={t("hiredBy")} defaultValue={values?.hired_by_name} maxLength={200} />
      <Field id="propertyLegalDescription" label={t("legal")}>
        <Textarea
          id="propertyLegalDescription"
          name="propertyLegalDescription"
          defaultValue={values?.property_legal_description ?? ""}
          maxLength={2000}
        />
      </Field>
    </>
  );
}
