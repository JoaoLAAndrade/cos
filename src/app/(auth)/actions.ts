"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { ORG_COOKIE } from "@/lib/auth/active-org";
import { SESSION_COOKIE_OPTIONS } from "@/lib/auth/cookies";
import { authErrorKey, newPasswordError } from "@/lib/auth/forms";
import { getSessionUser } from "@/lib/auth/session";
import { LOCALE_COOKIE, parseLocale } from "@/lib/locale";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

const text = (form: FormData, name: string) => String(form.get(name) ?? "");
const failed = (error: string): ActionResult => ({ ok: false, error });

export async function signIn(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const email = text(form, "email").trim();
  const password = text(form, "password");
  if (!email || !password) return failed("missingFields");

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return failed(authErrorKey(error.code));

  const profile = await supabase.from("profiles").select("locale").eq("id", data.user.id).single();
  if (profile.data) {
    (await cookies()).set(LOCALE_COOKIE, parseLocale(profile.data.locale), SESSION_COOKIE_OPTIONS);
  }
  redirect("/");
}

export async function changePassword(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const password = text(form, "password");
  const invalid = newPasswordError(password, text(form, "confirm"));
  if (invalid) return failed(invalid);

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return failed(authErrorKey(error.code));

  // Users may not write this column themselves; only reached after the password really changed.
  const cleared = await createAdminSupabase()
    .from("profiles")
    .update({ must_change_password: false })
    .eq("id", user.userId);
  if (cleared.error) return failed("generic");
  redirect("/");
}

export async function signOut(): Promise<void> {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete(ORG_COOKIE);
  redirect("/login");
}
