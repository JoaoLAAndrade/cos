"use client";

import { useId, useRef } from "react";
import { useTranslations } from "next-intl";
import SignatureCanvas from "react-signature-canvas";
import { Field } from "@/components/form-fields";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { WAIVER_TEXT_FIELDS, type WaiverRow } from "@/lib/lien-waivers/outgoing";
import { waiverMaxLength } from "@/lib/validation/waiver";
import { deleteWaiverDraft, newOutgoingWaiver, saveWaiverDraft, signOutgoingWaiver } from "./actions";

const ERRORS = "waivers.errors";

/** Under a client payment: which form to prepare. */
export function GenerateWaiverForm({ paymentId }: { paymentId: string }) {
  const t = useTranslations("waivers");
  const uid = useId();
  return (
    <SettingsForm action={newOutgoingWaiver.bind(null, paymentId)} errors={ERRORS} className="flex flex-col gap-2">
      {(pending) => (
        <div role="form" aria-label={t("generate")} className="flex flex-wrap items-end gap-2">
          <Field id={`${uid}form`} label={t("form")}>
            <NativeSelect id={`${uid}form`} name="form" defaultValue="interim">
              <option value="interim">{t("forms.interim")}</option>
              <option value="final">{t("forms.final")}</option>
            </NativeSelect>
          </Field>
          <Button type="submit" variant="outline" disabled={pending} className="h-10">
            {t("generate")}
          </Button>
        </div>
      )}
    </SettingsForm>
  );
}

export function WaiverDraftForm({ id, waiver }: { id: string; waiver: WaiverRow }) {
  const t = useTranslations("waivers");
  const uid = useId();
  return (
    <SettingsForm action={saveWaiverDraft.bind(null, id)} errors={ERRORS} success={t("saved")} className="flex flex-col gap-3">
      {(pending) => (
        <div role="form" aria-label={t("details")} className="flex flex-col gap-3">
          {waiver.form === "interim" && (
            <Field id={`${uid}through_date`} label={t("fields.through_date")}>
              <Input id={`${uid}through_date`} name="through_date" type="date" defaultValue={waiver.through_date ?? ""} required />
            </Field>
          )}
          {WAIVER_TEXT_FIELDS.map((name) => {
            const props = { id: `${uid}${name}`, name, defaultValue: waiver[name] ?? "", maxLength: waiverMaxLength[name] };
            return (
              <Field key={name} id={props.id} label={t(`fields.${name}`)}>
                {name === "property_description" || name === "work_description" ? <Textarea {...props} /> : <Input {...props} />}
              </Field>
            );
          })}
          <Button type="submit" variant="outline" disabled={pending} className="h-10 self-start">
            {t("save")}
          </Button>
        </div>
      )}
    </SettingsForm>
  );
}

/** Owner and admin only: a drawing and a name, signed for the company. */
export function SignWaiverForm({ id, version, signerName }: { id: string; version: string; signerName: string }) {
  const t = useTranslations("waivers");
  const pad = useRef<SignatureCanvas>(null);
  const uid = useId();
  return (
    <SettingsForm
      action={async (_, form) => {
        const signaturePng = !pad.current || pad.current.isEmpty() ? "" : pad.current.getCanvas().toDataURL("image/png");
        return signOutgoingWaiver(id, { signerName: String(form.get("signerName") ?? ""), signaturePng }, version);
      }}
      errors={ERRORS}
      className="flex flex-col gap-3 rounded-lg border p-3"
    >
      {(pending) => (
        <>
          <p className="text-sm text-muted-foreground">{t("signHelp")}</p>
          <Field id={`${uid}name`} label={t("signerName")}>
            <Input id={`${uid}name`} name="signerName" defaultValue={signerName} autoComplete="name" maxLength={200} required />
          </Field>
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span id={`${uid}signature`} className="text-sm font-medium">{t("signature")}</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => pad.current?.clear()}>
                {t("clear")}
              </Button>
            </div>
            {/* White in every theme, because the ink is dark and it is printed on paper. */}
            <SignatureCanvas
              ref={pad}
              clearOnResize={false}
              penColor="#111827"
              canvasProps={{ className: "h-40 w-full touch-none rounded-lg border bg-white", "aria-labelledby": `${uid}signature`, role: "img" }}
            />
          </div>
          <Button type="submit" disabled={pending} className="h-12 text-base">
            {t("sign")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}

export function DeleteWaiverForm({ id }: { id: string }) {
  const t = useTranslations("waivers");
  return (
    <SettingsForm action={() => deleteWaiverDraft(id)} errors={ERRORS} className="flex flex-col items-start gap-1">
      {(pending) => (
        <Button type="submit" variant="ghost" size="sm" disabled={pending}>
          {t("remove")}
        </Button>
      )}
    </SettingsForm>
  );
}
