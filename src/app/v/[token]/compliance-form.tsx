"use client";

import { Field } from "@/components/form-fields";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { COI_COVERAGES, parseComplianceForm, TAX_CLASSIFICATIONS, TIN_TYPES } from "@/lib/validation/compliance";
import { submitPortalCompliance } from "./actions";
import { UploadForm, type UploadTexts } from "./upload-form";

type Labels = {
  legalName: string;
  businessName: string;
  taxClassification: string;
  classifications: Record<(typeof TAX_CLASSIFICATIONS)[number], string>;
  tinType: string;
  tinTypes: Record<(typeof TIN_TYPES)[number], string>;
  tinLast4: string;
  tinHelp: string;
  signedOn: string;
  coverage: string;
  coverages: Record<(typeof COI_COVERAGES)[number], string>;
  expiresOn: string;
  insurer: string;
  policyNumber: string;
  limit: string;
};
type Texts = UploadTexts & { w9Title: string; coiTitle: string; sendW9: string; sendCoi: string; documentSent: string };
type Props = { token: string; today: string; labels: Labels; texts: Texts };

function ComplianceForm({ token, today, texts, kind, children }: Omit<Props, "labels"> & { kind: "w9" | "coi"; children: React.ReactNode }) {
  // Checked before anything leaves the browser: a full TIN typed by mistake is never sent.
  function prepare(form: FormData) {
    form.set("kind", kind);
    // The server writes its own day.
    form.set("receivedOn", today);
    const parsed = parseComplianceForm(form);
    return parsed.ok ? null : parsed.error;
  }
  return (
    <UploadForm
      title={kind === "w9" ? texts.w9Title : texts.coiTitle}
      submitLabel={kind === "w9" ? texts.sendW9 : texts.sendCoi}
      sentLabel={texts.documentSent}
      texts={texts}
      prepare={prepare}
      send={submitPortalCompliance.bind(null, token)}
    >
      {children}
    </UploadForm>
  );
}

export function PortalW9Form({ labels, ...props }: Props) {
  return (
    <ComplianceForm {...props} kind="w9">
      <Field id="legalName" label={labels.legalName}>
        <Input id="legalName" name="legalName" maxLength={200} required />
      </Field>
      <Field id="businessName" label={labels.businessName}>
        <Input id="businessName" name="businessName" maxLength={200} />
      </Field>
      <Field id="taxClassification" label={labels.taxClassification}>
        <NativeSelect id="taxClassification" name="taxClassification" defaultValue="individual">
          {TAX_CLASSIFICATIONS.map((value) => (
            <option key={value} value={value}>
              {labels.classifications[value]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="tinType" label={labels.tinType}>
        <NativeSelect id="tinType" name="tinType" defaultValue="ssn">
          {TIN_TYPES.map((value) => (
            <option key={value} value={value}>
              {labels.tinTypes[value]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="tinLast4" label={labels.tinLast4}>
        {/* No maxLength: it would cut five digits down to four without a word. */}
        <Input id="tinLast4" name="tinLast4" inputMode="numeric" autoComplete="off" required aria-describedby="tinHelp" />
        <p id="tinHelp" className="text-sm text-muted-foreground">
          {labels.tinHelp}
        </p>
      </Field>
      <Field id="signedOn" label={labels.signedOn}>
        <Input id="signedOn" name="signedOn" type="date" />
      </Field>
    </ComplianceForm>
  );
}

export function PortalCoiForm({ labels, ...props }: Props) {
  return (
    <ComplianceForm {...props} kind="coi">
      <Field id="coverage" label={labels.coverage}>
        <NativeSelect id="coverage" name="coverage" defaultValue="general_liability">
          {COI_COVERAGES.map((value) => (
            <option key={value} value={value}>
              {labels.coverages[value]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="expiresOn" label={labels.expiresOn}>
        <Input id="expiresOn" name="expiresOn" type="date" required />
      </Field>
      <Field id="insurer" label={labels.insurer}>
        <Input id="insurer" name="insurer" maxLength={200} />
      </Field>
      <Field id="policyNumber" label={labels.policyNumber}>
        <Input id="policyNumber" name="policyNumber" maxLength={100} />
      </Field>
      <Field id="limit" label={labels.limit}>
        <Input id="limit" name="limit" inputMode="decimal" />
      </Field>
    </ComplianceForm>
  );
}
