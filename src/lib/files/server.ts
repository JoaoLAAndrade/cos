import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { createServerSupabase } from "@/lib/supabase/server";
import { JOB_FILES } from "./upload";

/** A one hour address, signed as the user: another company's path is refused by storage. */
export async function getSignedUrl(path: string): Promise<string> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.storage.from(JOB_FILES).createSignedUrl(path, 3600);
  if (error) throw new Error(`file unavailable: ${error.message}`);
  return data.signedUrl;
}

/** Removes a file nothing points at: the record first, then the stored object. */
export async function removeJobFile(supabase: SupabaseClient<Database>, orgId: string, fileId: string) {
  const { data, error } = await supabase.from("files").delete().eq("organization_id", orgId).eq("id", fileId).select("storage_path");
  if (error || !data.length) return;
  const removed = await supabase.storage.from(JOB_FILES).remove([data[0].storage_path]);
  if (removed.error) console.error(`stored file left behind: ${removed.error.message}`);
}
