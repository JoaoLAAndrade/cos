"use client";

import { useId, useState } from "react";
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
import { createExpense, deleteExpense, updateExpense } from "./actions";

type Props = {
  orgId: string;
  jobId: string;
  today: string;
  vendors: { id: string; name: string }[];
  costCodes: { id: string; code: string; name: string }[];
  /** The expense being changed; without it the form creates one. */
  expense?: {
    id: string;
    spentOn: string;
    amountCents: number;
    description: string;
    costType: string;
    costCodeId: string | null;
    vendorId: string | null;
  };
  onSaved?: () => void;
};

export function ExpenseForm({ orgId, jobId, today, vendors, costCodes, expense, onSaved }: Props) {
  const t = useTranslations("expenses");
  const uid = useId();
  const title = expense ? t("edit") : t("new");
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
    const result = expense ? await updateExpense(expense.id, parsed.input, fileId) : await createExpense(jobId, parsed.input, fileId);
    if (result.ok) {
      setReceipts([]);
      setSaved((n) => n + 1);
      onSaved?.();
    }
    return result;
  }

  return (
    <section role="form" aria-label={title} className="flex flex-col gap-3 rounded-lg border p-3">
      <h2 className="font-medium">{title}</h2>
      <SettingsForm key={saved} action={(_, form) => submit(form)} errors="expenses.errors" className="flex flex-col gap-3">
        {(pending) => (
          <>
            <Field id={`${uid}spentOn`} label={t("spentOn")}>
              <Input id={`${uid}spentOn`} name="spentOn" type="date" defaultValue={expense?.spentOn ?? today} required />
            </Field>
            <Field id={`${uid}amount`} label={t("amount")}>
              <Input id={`${uid}amount`} name="amount" inputMode="decimal" defaultValue={expense && (expense.amountCents / 100).toFixed(2)} required />
            </Field>
            <Field id={`${uid}description`} label={t("description")}>
              <Input id={`${uid}description`} name="description" maxLength={500} defaultValue={expense?.description} required />
            </Field>
            <Field id={`${uid}costType`} label={t("costType")}>
              <NativeSelect id={`${uid}costType`} name="costType" defaultValue={expense?.costType ?? "material"}>
                {COST_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {types(type)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id={`${uid}costCodeId`} label={t("costCode")}>
              <NativeSelect id={`${uid}costCodeId`} name="costCodeId" defaultValue={expense?.costCodeId ?? ""}>
                <option value="">{t("noCostCode")}</option>
                {costCodes.map((code) => (
                  <option key={code.id} value={code.id}>
                    {code.code} {code.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id={`${uid}vendorId`} label={t("vendor")}>
              <NativeSelect id={`${uid}vendorId`} name="vendorId" defaultValue={expense?.vendorId ?? ""}>
                <option value="">{t("noVendor")}</option>
                {vendors.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <PhotoPicker label={t("receipt")} files={receipts} onChange={setReceipts} accept="image/*,application/pdf" disabled={pending} />
            {expense && <p className="text-sm text-muted-foreground">{t("keepReceipt")}</p>}
            <Button type="submit" disabled={pending} className="h-10">
              {pending ? t("saving") : t(expense ? "saveChanges" : "save")}
            </Button>
          </>
        )}
      </SettingsForm>
    </section>
  );
}

/** The form is only on the page while open: one set of fields at a time per expense. */
export function EditExpense(props: Omit<Props, "onSaved"> & Required<Pick<Props, "expense">>) {
  const t = useTranslations("expenses");
  const common = useTranslations("common");
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <Button type="button" variant="ghost" size="sm" className="w-fit self-end" onClick={() => setOpen(!open)}>
        {open ? common("cancel") : t("edit")}
      </Button>
      {open && <ExpenseForm {...props} onSaved={() => setOpen(false)} />}
    </div>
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
