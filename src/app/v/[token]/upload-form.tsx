"use client";

// What the two upload forms of the portal share. The words come from the page:
// a visitor's language is in the address, not in the app's cookie.
import { useState, useTransition } from "react";
import { Field } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/action-result";
import { compressImage } from "@/lib/files/compress";
import { PORTAL_MAX_BYTES } from "@/lib/portal/rules";

export type UploadTexts = { file: string; sending: string; errors: Record<string, string> };

export function UploadForm({
  title,
  submitLabel,
  sentLabel,
  texts,
  prepare,
  send,
  children,
}: {
  title: string;
  submitLabel: string;
  sentLabel: string;
  texts: UploadTexts;
  /** Checks the fields before anything leaves the browser; gives an error key or null. */
  prepare?: (form: FormData) => string | null;
  send: (form: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // A new key empties the fields after sending.
  const [round, setRound] = useState(0);
  const [pending, start] = useTransition();
  const id = `${title.replace(/\W+/g, "-")}-file`;

  async function deliver(form: FormData): Promise<string | null> {
    const refused = prepare?.(form);
    if (refused) return refused;
    const chosen = form.get("file");
    if (!(chosen instanceof File) || chosen.size === 0) return "fileRequired";
    const file = await compressImage(chosen);
    if (file.size > PORTAL_MAX_BYTES) return "fileTooLarge";
    // The original name stays on the phone: it could carry the TIN.
    form.set("file", file, "upload");
    try {
      const result = await send(form);
      return result.ok ? null : result.error;
    } catch {
      return "generic";
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSent(false);
    start(async () => {
      const refused = await deliver(form);
      setError(refused);
      if (!refused) {
        setSent(true);
        setRound((n) => n + 1);
      }
    });
  }

  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">{title}</summary>
      <form key={round} aria-label={title} onSubmit={submit} className="flex flex-col gap-3 pt-4">
        {children}
        <Field id={id} label={texts.file}>
          <Input id={id} name="file" type="file" accept="application/pdf,image/jpeg,image/png" required className="h-auto py-2" />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {texts.errors[error] ?? texts.errors.generic}
          </p>
        )}
        <Button type="submit" disabled={pending} className="h-10">
          {pending ? texts.sending : submitLabel}
        </Button>
      </form>
      {sent && (
        <p role="status" className="pt-3 text-sm font-medium">
          {sentLabel}
        </p>
      )}
    </details>
  );
}
