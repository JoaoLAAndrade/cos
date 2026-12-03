"use client";

import { startTransition, useActionState } from "react";
import { useTranslations } from "next-intl";
import type { ActionResult } from "@/lib/action-result";

export type FormResult = ActionResult & { tempPassword?: string };

type Props = {
  action: (state: FormResult | null, form: FormData) => Promise<FormResult>;
  children: (pending: boolean) => React.ReactNode;
  success?: string;
  /** Namespace of the error keys the action returns. */
  errors?: string;
  className?: string;
};

/** A settings form: keeps what was typed, and shows the error, success or temporary password. */
export function SettingsForm({ action, children, success, errors = "settings.errors", className = "flex flex-col gap-4" }: Props) {
  const t = useTranslations("settings");
  const tErrors = useTranslations(errors);
  const [state, formAction, pending] = useActionState(action, null);

  return (
    <form
      action={formAction}
      className={className}
      onSubmit={(event) => {
        // Submitting by hand stops React from clearing the fields afterwards.
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      {children(pending)}
      {state && !state.ok && (
        <p role="alert" className="text-sm text-destructive">
          {tErrors(state.error, state.params)}
        </p>
      )}
      {state?.ok && success && !pending && (
        <p role="status" className="text-sm text-muted-foreground">
          {success}
        </p>
      )}
      {state?.ok && state.tempPassword && (
        <div role="status" className="flex w-full flex-col gap-1 rounded-lg border p-3">
          <p className="text-sm font-medium">{t("tempPassword")}</p>
          <code data-testid="temp-password" className="text-lg select-all">
            {state.tempPassword}
          </code>
          <p className="text-sm text-muted-foreground">{t("tempPasswordHelp")}</p>
        </div>
      )}
    </form>
  );
}
