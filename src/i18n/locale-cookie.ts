"use server";

import { cookies } from "next/headers";
import { SESSION_COOKIE_OPTIONS } from "@/lib/auth/cookies";
import { type AppLocale, LOCALE_COOKIE, LOCALES } from "@/lib/locale";
import { createServerSupabase } from "@/lib/supabase/server";

export async function setLocale(locale: AppLocale): Promise<void> {
  // Server actions receive whatever the browser sends, whatever the type says.
  if (!LOCALES.includes(locale)) return;
  const store = await cookies();
  store.set(LOCALE_COOKIE, locale, SESSION_COOKIE_OPTIONS);

  // The profile wins at the next login, so it has to follow the choice.
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return;
  const { error } = await supabase.from("profiles").update({ locale }).eq("id", data.user.id);
  if (error) throw new Error(`could not save language: ${error.message}`);
}
