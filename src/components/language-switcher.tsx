"use client";

import { useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { setLocale } from "@/i18n/locale-cookie";
import { type AppLocale, LOCALES } from "@/lib/locale";

export function LanguageSwitcher() {
  const t = useTranslations("common");
  const current = useLocale();
  const [pending, startTransition] = useTransition();

  function change(locale: AppLocale) {
    startTransition(async () => {
      await setLocale(locale);
      window.location.reload();
    });
  }

  return (
    <div role="group" aria-label={t("language")} className="flex gap-2">
      {LOCALES.map((locale) => (
        <Button
          key={locale}
          type="button"
          lang={locale}
          variant={locale === current ? "default" : "outline"}
          aria-pressed={locale === current}
          disabled={pending}
          onClick={() => change(locale)}
        >
          {t(`languages.${locale}`)}
        </Button>
      ))}
    </div>
  );
}
