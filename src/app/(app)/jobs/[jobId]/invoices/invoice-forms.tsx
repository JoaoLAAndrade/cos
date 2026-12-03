"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Field } from "@/components/form-fields";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createFinalInvoice, deletePayment, revokeInvoiceLink, saveDraftInvoice, sendInvoice, voidInvoice } from "./actions";

export function FinalInvoiceForm({ jobId }: { jobId: string }) {
  const t = useTranslations("invoices");
  return (
    <SettingsForm action={() => createFinalInvoice(jobId)} errors="invoices.errors" className="flex flex-col items-start gap-2">
      {(pending) => (
        <>
          <Button type="submit" disabled={pending} className="h-10">
            {t("createFinal")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("createFinalHelp")}</p>
        </>
      )}
    </SettingsForm>
  );
}

export function DatesForm({ id, issueDate, dueDate }: { id: string; issueDate: string; dueDate: string | null }) {
  const t = useTranslations("invoices");
  return (
    <SettingsForm action={saveDraftInvoice.bind(null, id)} errors="invoices.errors" success={t("saved")} className="flex flex-col gap-3">
      {(pending) => (
        <>
          <Field id="issueDate" label={t("issueDate")}>
            <Input id="issueDate" name="issueDate" type="date" defaultValue={issueDate} required />
          </Field>
          <Field id="dueDate" label={t("dueDate")}>
            <Input id="dueDate" name="dueDate" type="date" defaultValue={dueDate ?? ""} />
          </Field>
          <Button type="submit" variant="outline" disabled={pending} className="h-10 self-start">
            {t("saveDates")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}

/** The new link is shown here and nowhere else, because it cannot be read back. */
export function SendInvoiceForm({ id, draft, linked }: { id: string; draft: boolean; linked: boolean }) {
  const t = useTranslations("invoices");
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <SettingsForm
        action={async () => {
          setCopied(false);
          const result = await sendInvoice(id);
          if (result.ok) setUrl(result.url ?? "");
          return result;
        }}
        errors="invoices.errors"
        className="flex flex-col items-start gap-2"
      >
        {(pending) => (
          <>
            <Button type="submit" variant={draft ? "default" : "outline"} disabled={pending} className="h-10">
              {t(draft ? "send" : "newLink")}
            </Button>
            {draft && <p className="text-xs text-muted-foreground">{t("sendHelp")}</p>}
          </>
        )}
      </SettingsForm>
      {url && (
        <div className="flex flex-col gap-2 rounded-lg border p-3">
          <p className="text-sm font-medium">{t("linkReady")}</p>
          <Input readOnly value={url} aria-label={t("link")} onFocus={(event) => event.target.select()} />
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                // Not available outside https; the address above can be selected by hand.
                if (!navigator.clipboard) return;
                await navigator.clipboard.writeText(url);
                setCopied(true);
              }}
            >
              {t("copy")}
            </Button>
            {copied && <span role="status" className="text-sm">{t("copied")}</span>}
          </div>
          <p className="text-sm text-muted-foreground">{t("linkHelp")}</p>
        </div>
      )}
      {linked && (
        <SettingsForm
          action={async () => {
            const result = await revokeInvoiceLink(id);
            if (result.ok) setUrl("");
            return result;
          }}
          errors="invoices.errors"
          className="flex flex-col items-start gap-1"
        >
          {(pending) => (
            <>
              <Button type="submit" variant="ghost" size="sm" disabled={pending}>
                {t("revoke")}
              </Button>
              <p className="text-xs text-muted-foreground">{t("revokeHelp")}</p>
            </>
          )}
        </SettingsForm>
      )}
    </div>
  );
}

export function VoidInvoiceForm({ id }: { id: string }) {
  const t = useTranslations("invoices");
  return (
    <SettingsForm action={() => voidInvoice(id)} errors="invoices.errors" className="flex flex-col items-start gap-1">
      {(pending) => (
        <>
          <Button type="submit" variant="destructive" size="sm" disabled={pending}>
            {t("void")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("voidHelp")}</p>
        </>
      )}
    </SettingsForm>
  );
}

export function DeletePaymentForm({ id }: { id: string }) {
  const t = useTranslations("invoices");
  return (
    <SettingsForm action={() => deletePayment(id)} errors="invoices.errors" className="flex flex-col items-end gap-1">
      {(pending) => (
        <Button type="submit" variant="ghost" size="sm" disabled={pending}>
          {t("deletePayment")}
        </Button>
      )}
    </SettingsForm>
  );
}
