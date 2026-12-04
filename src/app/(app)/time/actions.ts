"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { createServerSupabase } from "@/lib/supabase/server";
import { toLocalInput, zonedIso } from "@/lib/time/entries";
import { isUuid } from "@/lib/validation/crm";
import { type ClockLocation, type EditEntryInput, editEntrySchema, readLocation } from "@/lib/validation/time";

const failed = (error: string) => ({ ok: false as const, error });

// The generated types do not say that the database accepts a missing coordinate.
function rpcLocation(input: ClockLocation) {
  const { lat, lng, accuracy, status } = readLocation(input);
  return { p_lat: lat as number, p_lng: lng as number, p_accuracy: accuracy as number, p_status: status };
}

/** Starts the clock of whoever is asking. The time is the database's, never the phone's. */
function revalidate() {
  revalidatePath("/time", "layout");
  revalidatePath("/");
}

export async function clockIn(jobId: string, loc: ClockLocation): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "time.own");
  if (denied) return denied;
  if (!isUuid(jobId)) return failed("jobRequired");
  const supabase = await createServerSupabase();
  const job = await supabase.from("jobs").select("id").eq("organization_id", membership.orgId).eq("id", jobId).maybeSingle();
  if (job.error) return failed("generic");
  if (!job.data) return failed("jobRequired");
  const { error } = await supabase.rpc("clock_in", { p_job: jobId, ...rpcLocation(loc) });
  // Also after a refusal: an old screen catches up.
  revalidate();
  // 23505: one open entry per person, so a second tap or a second phone changes nothing.
  if (error) return failed(error.code === "23505" ? "alreadyIn" : "generic");
  return { ok: true };
}

export async function clockOut(loc: ClockLocation): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "time.own");
  if (denied) return denied;
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("clock_out", rpcLocation(loc));
  revalidate();
  // P0002: nothing was open.
  if (error) return failed(error.code === "P0002" ? "notIn" : "generic");
  return { ok: true };
}

const ERROR_BY_FIELD: Record<string, string> = { reason: "reasonRequired", clockOut: "invalidTimes" };

/** Corrects the times of an entry. Who, when and why stay on the entry. */
export async function editEntry(id: string, input: EditEntryInput): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "time.edit");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(id)) return failed("invalidInput");
  const parsed = editEntrySchema.safeParse(input);
  if (!parsed.success) return failed(ERROR_BY_FIELD[String(parsed.error.issues[0].path[0])] ?? "invalidInput");
  const supabase = await createServerSupabase();
  const [org, entry] = await Promise.all([
    supabase.from("organizations").select("timezone").eq("id", orgId).single(),
    supabase.from("time_entries").select("clock_in_at, clock_out_at").eq("organization_id", orgId).eq("id", id).maybeSingle(),
  ]);
  if (org.error || entry.error) return failed("generic");
  if (!entry.data) return failed("notFound");
  const tz = org.data.timezone;
  // The fields show minutes only: a time left as it was keeps its seconds.
  const instant = (typed: string, old: string | null) => (old && toLocalInput(old, tz) === typed ? old : zonedIso(typed, tz));
  const { clockIn: typedIn, clockOut: typedOut, reason } = parsed.data;
  if (!typedOut && entry.data.clock_out_at) return failed("invalidTimes");
  const newIn = instant(typedIn, entry.data.clock_in_at);
  const newOut = typedOut ? instant(typedOut, entry.data.clock_out_at) : null;
  if (Math.max(Date.parse(newIn), newOut ? Date.parse(newOut) : 0) > Date.now()) return failed("futureTime");
  const { error } = await supabase.rpc("edit_time_entry", { p_id: id, p_in: newIn, p_out: newOut as string, p_reason: reason });
  if (error?.message === "own_time_entry") return failed("ownEntry");
  if (error) return failed(error.code === "23514" ? "invalidTimes" : "generic");
  revalidate();
  return { ok: true };
}
