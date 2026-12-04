"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { SettingsForm } from "@/components/settings-form";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/action-result";

type Props = {
  /** Text of the button that opens the question. */
  label: string;
  title: string;
  description: string;
  action: () => Promise<ActionResult>;
  /** Namespace of the error keys the action returns. */
  errors: string;
};

/** A delete button that asks first. A refused delete keeps the dialog open with the reason. */
export function ConfirmDelete({ label, title, description, action, errors }: Props) {
  const t = useTranslations("common");
  const [open, setOpen] = useState(false);

  async function run() {
    const result = await action();
    // An action that redirects gives no result back.
    if (result?.ok) setOpen(false);
    return result;
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="w-fit">
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
        <SettingsForm action={run} errors={errors} className="flex flex-col gap-3">
          {(pending) => (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <AlertDialogCancel asChild>
                <Button type="button" variant="outline" disabled={pending}>
                  {t("cancel")}
                </Button>
              </AlertDialogCancel>
              <Button type="submit" variant="destructive" disabled={pending}>
                {t("confirmDelete")}
              </Button>
            </div>
          )}
        </SettingsForm>
      </AlertDialogContent>
    </AlertDialog>
  );
}
