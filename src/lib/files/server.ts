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
  await removeObject(supabase, data[0].storage_path);
}

/** The receipt of a refused expense: the database only lets go of the caller's own fresh, unused upload. */
export async function discardReceipt(supabase: SupabaseClient<Database>, orgId: string, jobId: string, fileId: string) {
  const { data, error } = await supabase.rpc("discard_receipt", { p_org: orgId, p_job: jobId, p_file: fileId });
  if (error || !data) return;
  await removeObject(supabase, data);
}

async function removeObject(supabase: SupabaseClient<Database>, path: string) {
  const removed = await supabase.storage.from(JOB_FILES).remove([path]);
  if (removed.error) console.error(`stored file left behind: ${removed.error.message}`);
}
