"use client";

import { Field } from "@/components/form-fields";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { submitPortalBill } from "./actions";
import { UploadForm, type UploadTexts } from "./upload-form";

type Texts = UploadTexts & { billTitle: string; against: string; choose: string; number: string; billDate: string; amount: string; sendBill: string; billSent: string };

export function BillForm({ token, today, options, texts }: { token: string; today: string; options: { value: string; label: string }[]; texts: Texts }) {
  return (
    <UploadForm title={texts.billTitle} submitLabel={texts.sendBill} sentLabel={texts.billSent} texts={texts} send={submitPortalBill.bind(null, token)}>
      <Field id="against" label={texts.against}>
        <NativeSelect id="against" name="against" defaultValue="" required>
          <option value="">{texts.choose}</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="vendorRef" label={texts.number}>
        <Input id="vendorRef" name="vendorRef" maxLength={100} required />
      </Field>
      <Field id="billDate" label={texts.billDate}>
        <Input id="billDate" name="billDate" type="date" defaultValue={today} required />
      </Field>
      <Field id="amount" label={texts.amount}>
        <Input id="amount" name="amount" inputMode="decimal" required />
      </Field>
    </UploadForm>
  );
}
