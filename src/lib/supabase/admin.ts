import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { publicSupabaseEnv } from "./env";

/** Bypasses row level security. Check who is asking before using it. */
export function createAdminSupabase() {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("SUPABASE_SECRET_KEY is not configured");
  return createClient<Database>(publicSupabaseEnv().url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
