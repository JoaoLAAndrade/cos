"use client";

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

type TextProps = Omit<React.ComponentProps<"input">, "defaultValue"> & {
  name: string;
  label: string;
  defaultValue?: string | null;
};

export function TextField({ name, label, defaultValue, ...props }: TextProps) {
  return (
    <Field id={name} label={label}>
      <Input id={name} name={name} defaultValue={defaultValue ?? ""} {...props} />
    </Field>
  );
}

type Address = {
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
};

export function AddressFields({ values }: { values?: Address }) {
  const t = useTranslations("common.addressFields");
  return (
    <>
      <TextField name="addressLine1" label={t("line1")} defaultValue={values?.address_line1} />
      <TextField name="addressLine2" label={t("line2")} defaultValue={values?.address_line2} />
      <TextField name="city" label={t("city")} defaultValue={values?.city} />
      <div className="grid grid-cols-2 gap-4">
        <TextField name="state" label={t("state")} defaultValue={values ? values.state : "GA"} />
        <TextField name="zip" label={t("zip")} defaultValue={values?.zip} inputMode="numeric" />
      </div>
    </>
  );
}
