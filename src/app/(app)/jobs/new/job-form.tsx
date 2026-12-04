"use client";

import { useTranslations } from "next-intl";
import { AddressFields, Field, TextField } from "@/components/form-fields";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { bpToPercent } from "@/lib/settings/org";
import { WaiverDetailsFields } from "../waiver-details-fields";
import { addJob } from "../actions";

type Props = { customers: { id: string; name: string }[]; depositBp: number };

export function JobForm({ customers, depositBp }: Props) {
  const t = useTranslations("jobs");
  return (
    <SettingsForm action={addJob} errors="jobs.errors">
      {(pending) => (
        <>
          <Field id="customerId" label={t("customer")}>
            <NativeSelect id="customerId" name="customerId" defaultValue="" required>
              <option value="" disabled>
                {t("chooseCustomer")}
              </option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <TextField name="name" label={t("name")} required />
          <AddressFields />
          <TextField
            name="depositPercent"
            label={t("depositPercent")}
            defaultValue={bpToPercent(depositBp)}
            inputMode="decimal"
            required
          />
          <TextField name="startDate" label={t("startDate")} type="date" />
          <TextField name="endDate" label={t("endDate")} type="date" />
          <details>
            <summary className="cursor-pointer text-sm font-medium">{t("waiverDetails.title")}</summary>
            <div className="mt-4 flex flex-col gap-4">
              <WaiverDetailsFields />
            </div>
          </details>
          <Button type="submit" disabled={pending}>
            {t("create")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}
