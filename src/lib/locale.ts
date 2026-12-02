export type AppLocale = "en" | "pt-BR";

export const LOCALES: readonly AppLocale[] = ["en", "pt-BR"];
export const DEFAULT_LOCALE: AppLocale = "en";
export const LOCALE_COOKIE = "cos_locale";

export function parseLocale(value: unknown): AppLocale {
  return LOCALES.find((locale) => locale === value) ?? DEFAULT_LOCALE;
}
