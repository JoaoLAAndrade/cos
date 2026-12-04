"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { JOB_FILES } from "@/lib/files/upload";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";
import { type DailyLogInput, parseDailyLog } from "@/lib/validation/daily-log";

const failed = (error: string) => ({ ok: false as const, error });

/** Returns the new id: the browser uploads the photos to it. */
export async function createDailyLog(jobId: string, input: DailyLogInput): Promise<ActionResult & { id?: string }> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "logs.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(jobId)) return failed("invalidInput");
  const parsed = parseDailyLog(input);
  if (!parsed.ok) return failed(parsed.error);
  const supabase = await createServerSupabase();
  // The database refuses a job of another company.
  const { data, error } = await supabase
    .from("daily_logs")
    .insert({ organization_id: orgId, job_id: jobId, log_date: parsed.input.logDate, body: parsed.input.body })
    .select("id")
    .single();
  if (error) return failed("generic");
  revalidatePath("/jobs", "layout");
  return { ok: true, id: data.id };
}

export async function updateDailyLog(logId: string, input: DailyLogInput): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "logs.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(logId)) return failed("invalidInput");
  const parsed = parseDailyLog(input);
  if (!parsed.ok) return failed(parsed.error);
  const supabase = await createServerSupabase();
  // Row level security lets only the author, an owner or an admin change it.
  const { data, error } = await supabase
    .from("daily_logs")
    .update({ log_date: parsed.input.logDate, body: parsed.input.body })
    .eq("organization_id", orgId)
    .eq("id", logId)
    .select("id");
  if (error) return failed("generic");
  if (!data.length) return failed("forbidden");
  revalidatePath("/jobs", "layout");
  return { ok: true };
}

export async function deleteDailyLog(logId: string): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "logs.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(logId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  // Read first: the photo records leave together with the log.
  const photos = await supabase.from("files").select("storage_path").eq("organization_id", orgId).eq("daily_log_id", logId);
  if (photos.error) return failed("generic");
  const { data, error } = await supabase.from("daily_logs").delete().eq("organization_id", orgId).eq("id", logId).select("id");
  if (error) return failed("generic");
  if (!data.length) return failed("forbidden");
  if (photos.data.length) {
    const removed = await supabase.storage.from(JOB_FILES).remove(photos.data.map((photo) => photo.storage_path));
    if (removed.error) console.error(`stored files left behind: ${removed.error.message}`);
  }
  revalidatePath("/jobs", "layout");
  return { ok: true };
}

export async function deletePhoto(fileId: string): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "logs.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(fileId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  // Row level security lets only an owner, an admin or whoever sent the photo remove it.
  // The record goes first: storage keeps an object while a record points at it.
  const { data, error } = await supabase
    .from("files")
    .delete()
    .eq("organization_id", orgId)
    .eq("id", fileId)
    .not("daily_log_id", "is", null)
    .select("storage_path");
  if (error) return failed("generic");
  if (!data.length) return failed("forbidden");
  const removed = await supabase.storage.from(JOB_FILES).remove([data[0].storage_path]);
  if (removed.error) console.error(`stored file left behind: ${removed.error.message}`);
  revalidatePath("/jobs", "layout");
  return { ok: true };
}
