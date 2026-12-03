import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { type AppLocale, parseLocale } from "@/lib/locale";
import { createServerSupabase } from "@/lib/supabase/server";

export type SessionUser = { userId: string; locale: AppLocale; mustChangePassword: boolean };

/** The signed-in user, or null. Asks the auth server, so a revoked user is not trusted. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const profile = await supabase
    .from("profiles")
    .select("locale, must_change_password")
    .eq("id", data.user.id)
    .single();
  // Failing loudly beats letting a temporary password through.
  if (profile.error) throw new Error(`profile unavailable: ${profile.error.message}`);
  return {
    userId: data.user.id,
    locale: parseLocale(profile.data.locale),
    mustChangePassword: profile.data.must_change_password,
  };
});

export async function requireUser(): Promise<{ userId: string; locale: AppLocale }> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  return { userId: user.userId, locale: user.locale };
}
