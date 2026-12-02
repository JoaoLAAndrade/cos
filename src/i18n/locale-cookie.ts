"use server";

import { cookies } from "next/headers";
import { type AppLocale, LOCALE_COOKIE, LOCALES } from "@/lib/locale";

export async function setLocale(locale: AppLocale): Promise<void> {
  // Server actions receive whatever the browser sends, whatever the type says.
  if (!LOCALES.includes(locale)) return;
  const store = await cookies();
  store.set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
}
