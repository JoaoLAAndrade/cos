"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Field } from "@/components/form-fields";
import { PhotoPicker } from "@/components/photo-picker";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { UploadError, uploadJobFile } from "@/lib/files/upload";
import { COST_TYPES } from "@/lib/validation/catalog";
import { parseExpenseForm } from "@/lib/validation/expense";
import { createExpense, deleteExpense } from "./actions";

type Props = {
  orgId: string;
  jobId: string;
  today: string;
  vendors: { id: string; name: string }[];
  costCodes: { id: string; code: string; name: string }[];
};

export function ExpenseForm({ orgId, jobId, today, vendors, costCodes }: Props) {
  const t = useTranslations("expenses");
  const types = useTranslations("catalog.costTypes");
  const [receipts, setReceipts] = useState<File[]>([]);
  // A new key empties the fields after saving.
  const [saved, setSaved] = useState(0);

  async function submit(form: FormData) {
    // Checked before the upload, so a typing mistake does not send the photo.
    const parsed = parseExpenseForm(form);
    if (!parsed.ok) return parsed;
    const [receipt] = receipts;
    let fileId: string | null = null;
    if (receipt && receipt.size > 0) {
      try {
        ({ fileId } = await uploadJobFile({ orgId, jobId, file: receipt }));
      } catch (error) {
        return { ok: false as const, error: error instanceof UploadError ? error.message : "uploadFailed" };
      }
    }
    const result = await createExpense(jobId, parsed.input, fileId);
    if (result.ok) {
      setReceipts([]);
      setSaved((n) => n + 1);
    }
    return result;
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border p-3">
      <h2 className="font-medium">{t("new")}</h2>
      <SettingsForm key={saved} action={(_, form) => submit(form)} errors="expenses.errors" className="flex flex-col gap-3">
        {(pending) => (
          <>
            <Field id="spentOn" label={t("spentOn")}>
              <Input id="spentOn" name="spentOn" type="date" defaultValue={today} required />
            </Field>
            <Field id="amount" label={t("amount")}>
              <Input id="amount" name="amount" inputMode="decimal" required />
            </Field>
            <Field id="description" label={t("description")}>
              <Input id="description" name="description" maxLength={500} required />
            </Field>
            <Field id="costType" label={t("costType")}>
              <NativeSelect id="costType" name="costType" defaultValue="material">
                {COST_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {types(type)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="costCodeId" label={t("costCode")}>
              <NativeSelect id="costCodeId" name="costCodeId" defaultValue="">
                <option value="">{t("noCostCode")}</option>
                {costCodes.map((code) => (
                  <option key={code.id} value={code.id}>
                    {code.code} {code.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="vendorId" label={t("vendor")}>
              <NativeSelect id="vendorId" name="vendorId" defaultValue="">
                <option value="">{t("noVendor")}</option>
                {vendors.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <PhotoPicker label={t("receipt")} files={receipts} onChange={setReceipts} accept="image/*,application/pdf" disabled={pending} />
            <Button type="submit" disabled={pending} className="h-10">
              {pending ? t("saving") : t("save")}
            </Button>
          </>
        )}
      </SettingsForm>
    </section>
  );
}

export function DeleteExpenseForm({ id }: { id: string }) {
  const t = useTranslations("expenses");
  return (
    <SettingsForm action={() => deleteExpense(id)} errors="expenses.errors" className="flex flex-col items-end gap-1">
      {(pending) => (
        <Button type="submit" variant="ghost" size="sm" disabled={pending}>
          {t("delete")}
        </Button>
      )}
    </SettingsForm>
  );
}
