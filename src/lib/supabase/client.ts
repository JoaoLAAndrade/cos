import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "./database.types";
import { publicSupabaseEnv } from "./env";

export function createBrowserSupabase() {
  const { url, key } = publicSupabaseEnv();
  return createBrowserClient<Database>(url, key);
}
