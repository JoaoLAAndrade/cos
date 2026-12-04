"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ConfirmDelete } from "@/components/confirm-delete";
import { Field } from "@/components/form-fields";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createChangeOrder, deleteChangeOrder, revokeChangeOrder, saveChangeOrder, sendChangeOrder } from "./actions";

type Order = { id: string; title: string; description: string | null };

/** Creates a change order, or edits the title and description of a draft. */
export function OrderForm({ jobId, order }: { jobId: string; order?: Order }) {
  const t = useTranslations("changeOrders");
  return (
    <SettingsForm
      action={order ? saveChangeOrder.bind(null, order.id) : createChangeOrder.bind(null, jobId)}
      errors="changeOrders.errors"
      success={order ? t("saved") : undefined}
      className="flex flex-col gap-3"
    >
      {(pending) => (
        <>
          <Field id="co-title" label={t("titleField")}>
            <Input id="co-title" name="title" defaultValue={order?.title} maxLength={200} required />
          </Field>
          <Field id="co-description" label={t("description")}>
            <Textarea id="co-description" name="description" defaultValue={order?.description ?? ""} maxLength={2000} />
          </Field>
          <Button type="submit" disabled={pending} className="h-10 self-start">
            {t(order ? "save" : "create")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}

/** The new link is shown here and nowhere else, because it cannot be read back. */
export function SendForm({ id, sent }: { id: string; sent: boolean }) {
  const t = useTranslations("changeOrders");
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <SettingsForm
        action={async () => {
          setCopied(false);
          const result = await sendChangeOrder(id);
          if (result.ok) setUrl(result.url ?? "");
          return result;
        }}
        errors="changeOrders.errors"
        className="flex flex-col items-start gap-2"
      >
        {(pending) => (
          <>
            <Button type="submit" disabled={pending} className="h-10">
              {t(sent ? "newLink" : "send")}
            </Button>
            {!sent && <p className="text-xs text-muted-foreground">{t("sendHelp")}</p>}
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
    </div>
  );
}

export function RevokeOrderForm({ id }: { id: string }) {
  const t = useTranslations("changeOrders");
  return (
    <SettingsForm action={() => revokeChangeOrder(id)} errors="changeOrders.errors" className="flex flex-col items-start gap-1">
      {(pending) => (
        <>
          <Button type="submit" variant="destructive" size="sm" disabled={pending}>
            {t("revoke")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("revokeHelp")}</p>
        </>
      )}
    </SettingsForm>
  );
}

export function DeleteOrderButton({ id, number }: { id: string; number: string }) {
  const t = useTranslations("changeOrders");
  return (
    <ConfirmDelete
      label={t("delete")}
      title={t("deleteTitle", { number })}
      description={t("deleteText")}
      action={() => deleteChangeOrder(id)}
      errors="changeOrders.errors"
    />
  );
}
