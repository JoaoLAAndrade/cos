"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Field } from "@/components/form-fields";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { PAYMENT_METHODS } from "@/lib/invoicing/rules";
import { savePayment } from "./actions";

type Props = { invoiceId: string; balance: string; today: string };

/** Writes down money already received. Nothing is charged here. */
export function PaymentDialog({ invoiceId, balance, today }: Props) {
  const t = useTranslations("invoices");
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="h-10 self-start">{t("recordPayment")}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogTitle>{t("recordPayment")}</DialogTitle>
        <DialogDescription>{t("recordHelp", { balance })}</DialogDescription>
        <SettingsForm
          action={async (state, form) => {
            const result = await savePayment(invoiceId, state, form);
            if (result.ok) setOpen(false);
            return result;
          }}
          errors="invoices.errors"
          className="flex flex-col gap-3"
        >
          {(pending) => (
            <>
              <Field id="amount" label={t("amount")}>
                <Input id="amount" name="amount" inputMode="decimal" required />
              </Field>
              <Field id="method" label={t("method")}>
                <NativeSelect id="method" name="method" defaultValue="check">
                  {PAYMENT_METHODS.map((method) => (
                    <option key={method} value={method}>
                      {t(`methods.${method}`)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="paidOn" label={t("paidOn")}>
                <Input id="paidOn" name="paidOn" type="date" defaultValue={today} required />
              </Field>
              <Field id="reference" label={t("reference")}>
                <Input id="reference" name="reference" maxLength={200} />
              </Field>
              <Button type="submit" disabled={pending} className="h-10">
                {t("savePayment")}
              </Button>
            </>
          )}
        </SettingsForm>
      </DialogContent>
    </Dialog>
  );
}
