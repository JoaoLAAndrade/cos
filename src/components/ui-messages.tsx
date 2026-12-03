import { NextIntlClientProvider } from "next-intl";

/**
 * The texts of the app for its client components. Used by the layouts of the app,
 * never by the root layout: public client pages must not receive them.
 */
export function UiMessages({ children }: { children: React.ReactNode }) {
  return <NextIntlClientProvider>{children}</NextIntlClientProvider>;
}
