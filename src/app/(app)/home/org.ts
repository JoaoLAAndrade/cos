import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";

export async function loadOrg(orgId: string) {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("organizations").select("name, timezone").eq("id", orgId).single();
  if (error) throw new Error(`organization unavailable: ${error.message}`);
  return data;
}
