"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { ConfirmDelete } from "@/components/confirm-delete";
import { Field } from "@/components/form-fields";
import { PhotoPicker } from "@/components/photo-picker";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/action-result";
import { UploadError, uploadJobFile } from "@/lib/files/upload";
import { formatUSD } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/invoicing/rules";
import { parseUSD } from "@/lib/money";
import { parseBillForm } from "@/lib/validation/bill";
import { COST_TYPES } from "@/lib/validation/catalog";
import { approveBill, createBill, deleteBillPayment, recordBillPayment, rejectBill, voidBill } from "./actions";

const ERRORS = "bills.errors";

type Props = {
  orgId: string;
  jobId: string;
  today: string;
  vendors: { id: string; name: string; type: string }[];
  /** Orders that can be billed, with what is left of each. */
  orders: { id: string; contactId: string; number: string; balanceCents: number }[];
  costCodes: { id: string; code: string; name: string }[];
};

export function BillForm({ orgId, jobId, today, vendors, orders, costCodes }: Props) {
  const t = useTranslations("bills");
  const types = useTranslations("contacts.types");
  const costTypes = useTranslations("catalog.costTypes");
  const uid = useId();
  const [contactId, setContactId] = useState("");
  const [orderId, setOrderId] = useState("");
  const [amount, setAmount] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  // A new key empties the fields after saving.
  const [saved, setSaved] = useState(0);
  const order = orders.find((o) => o.id === orderId);
  const over = order !== undefined && (parseUSD(amount) ?? 0) > order.balanceCents;

  async function submit(form: FormData) {
    // Checked before the upload, so a typing mistake does not send the file.
    const parsed = parseBillForm(form);
    if (!parsed.ok) return parsed;
    const [file] = files;
    if (file && file.size > 0) {
      try {
        form.set("fileId", (await uploadJobFile({ orgId, jobId, file })).fileId);
      } catch (error) {
        return { ok: false as const, error: error instanceof UploadError ? error.message : "uploadFailed" };
      }
    }
    const result = await createBill(jobId, form);
    if (result.ok) {
      setContactId("");
      setOrderId("");
      setAmount("");
      setFiles([]);
      setSaved((n) => n + 1);
    }
    return result;
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border p-3">
      <h2 className="font-medium">{t("new")}</h2>
      <SettingsForm key={saved} action={(_, form) => submit(form)} errors={ERRORS} className="flex flex-col gap-3">
        {(pending) => (
          <div role="form" aria-label={t("new")} className="flex flex-col gap-3">
            <Field id={`${uid}contact`} label={t("vendor")}>
              <NativeSelect
                id={`${uid}contact`}
                name="contactId"
                value={contactId}
                onChange={(e) => {
                  setContactId(e.target.value);
                  setOrderId("");
                }}
                required
              >
                <option value="">{t("chooseVendor")}</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({types(v.type as "sub" | "vendor")})
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id={`${uid}order`} label={t("purchaseOrder")}>
              <NativeSelect id={`${uid}order`} name="purchaseOrderId" value={orderId} onChange={(e) => setOrderId(e.target.value)}>
                <option value="">{t("noOrder")}</option>
                {orders
                  .filter((o) => o.contactId === contactId)
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {t("orderOption", { number: o.number, balance: formatUSD(o.balanceCents, "en") })}
                    </option>
                  ))}
              </NativeSelect>
            </Field>
            <Field id={`${uid}ref`} label={t("vendorRef")}>
              <Input id={`${uid}ref`} name="vendorRef" maxLength={100} />
            </Field>
            <Field id={`${uid}amount`} label={t("amount")}>
              <Input id={`${uid}amount`} name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
            </Field>
            {over && <p className="text-sm text-destructive">{t("overOrder")}</p>}
            <div className="grid grid-cols-2 gap-2">
              <Field id={`${uid}date`} label={t("billDate")}>
                <Input id={`${uid}date`} name="billDate" type="date" defaultValue={today} required />
              </Field>
              <Field id={`${uid}due`} label={t("dueOn")}>
                <Input id={`${uid}due`} name="dueOn" type="date" />
              </Field>
            </div>
            <Field id={`${uid}costType`} label={t("costType")}>
              <NativeSelect id={`${uid}costType`} name="costType" defaultValue="subcontractor">
                {COST_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {costTypes(type)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id={`${uid}costCode`} label={t("costCode")}>
              <NativeSelect id={`${uid}costCode`} name="costCodeId" defaultValue="">
                <option value="">{t("noCostCode")}</option>
                {costCodes.map((code) => (
                  <option key={code.id} value={code.id}>
                    {code.code} {code.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <PhotoPicker label={t("attachment")} files={files} onChange={setFiles} accept="image/*,application/pdf" disabled={pending} />
            <Button type="submit" disabled={pending} className="h-10">
              {pending ? t("saving") : t("create")}
            </Button>
          </div>
        )}
      </SettingsForm>
    </section>
  );
}

export function PaymentForm({ billId, balanceCents, today }: { billId: string; balanceCents: number; today: string }) {
  const t = useTranslations("bills");
  const methods = useTranslations("invoices.methods");
  const uid = useId();
  return (
    <section role="form" aria-label={t("pay")} className="flex flex-col gap-3 rounded-lg border p-3">
      <h2 className="font-medium">{t("pay")}</h2>
      <SettingsForm action={(_, form) => recordBillPayment(billId, form)} errors={ERRORS} className="flex flex-col gap-3">
        {(pending) => (
          // The key refills the amount when the balance changes.
          <div key={balanceCents} className="flex flex-col gap-3">
            <Field id={`${uid}amount`} label={t("paymentAmount")}>
              <Input id={`${uid}amount`} name="amount" inputMode="decimal" defaultValue={(balanceCents / 100).toFixed(2)} required />
            </Field>
            <Field id={`${uid}method`} label={t("method")}>
              <NativeSelect id={`${uid}method`} name="method" defaultValue="check">
                {PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {methods(method)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id={`${uid}paidOn`} label={t("paidOn")}>
              <Input id={`${uid}paidOn`} name="paidOn" type="date" defaultValue={today} max={today} required />
            </Field>
            <Field id={`${uid}reference`} label={t("reference")}>
              <Input id={`${uid}reference`} name="reference" maxLength={100} />
            </Field>
            <Button type="submit" disabled={pending} className="h-10 self-start">
              {t("recordPayment")}
            </Button>
          </div>
        )}
      </SettingsForm>
    </section>
  );
}

function ActionButton({ action, label, variant }: { action: () => Promise<ActionResult>; label: string; variant?: "outline" }) {
  return (
    <SettingsForm action={action} errors={ERRORS} className="flex flex-col gap-1">
      {(pending) => (
        <Button type="submit" size="sm" variant={variant} disabled={pending}>
          {label}
        </Button>
      )}
    </SettingsForm>
  );
}

export function DeletePaymentButton({ id }: { id: string }) {
  const t = useTranslations("bills");
  return (
    <ConfirmDelete
      label={t("deletePayment")}
      title={t("deletePaymentTitle")}
      description={t("deletePaymentText")}
      action={() => deleteBillPayment(id)}
      errors={ERRORS}
    />
  );
}

export function ApproveBillForm({ id }: { id: string }) {
  const t = useTranslations("bills");
  return <ActionButton action={() => approveBill(id)} label={t("approve")} />;
}

export function VoidBillForm({ id }: { id: string }) {
  const t = useTranslations("bills");
  return <ActionButton action={() => voidBill(id)} label={t("void")} variant="outline" />;
}

export function RejectBillForm({ id }: { id: string }) {
  const t = useTranslations("bills");
  const uid = useId();
  return (
    <details className="w-full">
      <summary className="w-fit cursor-pointer py-1 text-sm underline">{t("reject")}</summary>
      <SettingsForm action={(_, form) => rejectBill(id, String(form.get("reason") ?? ""))} errors={ERRORS} className="flex flex-col gap-2 pt-2">
        {(pending) => (
          <>
            <Field id={`${uid}reason`} label={t("reason")}>
              <Textarea id={`${uid}reason`} name="reason" maxLength={500} required />
            </Field>
            <Button type="submit" size="sm" variant="outline" disabled={pending} className="self-start">
              {t("confirmReject")}
            </Button>
          </>
        )}
      </SettingsForm>
    </details>
  );
}
