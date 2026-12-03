"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionResult } from "@/lib/action-result";

export type Field = {
  name: string;
  label: string;
  type?: "text" | "email" | "password";
  autoComplete?: string;
};

type Props = {
  action: (state: ActionResult | null, form: FormData) => Promise<ActionResult>;
  fields: Field[];
  submitLabel: string;
};

/** Small form for the auth screens: fields, one button, one translated error. */
export function ActionForm({ action, fields, submitLabel }: Props) {
  const t = useTranslations("auth.errors");
  // React clears a form after its action runs; the typed values are kept to avoid retyping.
  const [state, formAction, pending] = useActionState(
    async (previous: (ActionResult & { values?: FormData }) | null, form: FormData) => ({
      ...(await action(previous, form)),
      values: form,
    }),
    null,
  );

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {fields.map(({ name, label, type = "text", autoComplete }) => (
        <div key={name} className="flex flex-col gap-2">
          <Label htmlFor={name}>{label}</Label>
          <Input
            id={name}
            name={name}
            type={type}
            autoComplete={autoComplete}
            defaultValue={type === "password" ? undefined : String(state?.values?.get(name) ?? "")}
            required
          />
        </div>
      ))}
      {state && !state.ok && (
        <p role="alert" className="text-sm text-destructive">
          {t(state.error)}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {submitLabel}
      </Button>
    </form>
  );
}
