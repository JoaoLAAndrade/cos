"use client";

import { useTranslations } from "next-intl";
import { Button, buttonVariants } from "@/components/ui/button";

type Props = {
  label: string;
  files: File[];
  onChange: (files: File[]) => void;
  /** Keeps every pick and lets the gallery return several at once. Without it, a pick replaces the file. */
  multiple?: boolean;
  /** What the second button offers; the camera button always takes images only. */
  accept?: string;
  disabled?: boolean;
};

/** Two ways to add a photo: the camera, or what is already on the device. */
export function PhotoPicker({ label, files, onChange, multiple, accept = "image/*", disabled }: Props) {
  const t = useTranslations("common.photoPicker");

  function pick(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    // Emptied so the same file can be picked again after removing it.
    event.target.value = "";
    if (picked.length) onChange(multiple ? [...files, ...picked] : picked);
  }

  const button = buttonVariants({
    variant: "outline",
    className:
      "h-auto min-h-10 cursor-pointer py-2 text-center whitespace-normal has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-disabled:pointer-events-none has-disabled:opacity-50",
  });

  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        <label className={button}>
          {t("take")}
          <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={disabled} onChange={pick} />
        </label>
        <label className={button}>
          {t("choose")}
          <input type="file" accept={accept} multiple={multiple} className="sr-only" disabled={disabled} onChange={pick} />
        </label>
      </div>
      {files.length > 0 && (
        <ul className="flex flex-col gap-1">
          {files.map((file, index) => (
            <li key={index} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">{file.name}</span>
              <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(files.filter((_, i) => i !== index))}>
                {t("remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
