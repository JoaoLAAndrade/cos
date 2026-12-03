import "server-only";
import { z } from "zod";
import { todayIn } from "@/lib/proposals/rules";
import { type DateRange, weekRange } from "@/lib/schedule/tasks";
import { createServerSupabase } from "@/lib/supabase/server";
import { summarize, zonedIso } from "./entries";

const date = z.iso.date();
const PAGE = 1000;

/**
 * The entries and totals of a period, read as the user. Without a valid period:
 * the current week, Monday to Sunday.
 */
export async function loadTimeReport(orgId: string, start: unknown, end: unknown, formerMember: string) {
  const supabase = await createServerSupabase();
  const org = await supabase.from("organizations").select("timezone").eq("id", orgId).single();
  if (org.error) throw new Error(`organization unavailable: ${org.error.message}`);
  const tz = org.data.timezone;
  const week = weekRange(todayIn(tz, new Date()));
  const from = date.safeParse(start);
  const to = date.safeParse(end);
  const range: DateRange = from.success && to.success && from.data <= to.data ? { start: from.data, end: to.data } : week;
  const dayAfter = new Date(Date.parse(range.end) + 86_400_000).toISOString().slice(0, 10);

  const query = (offset: number) =>
    supabase
      .from("time_entries")
      .select("*, jobs(name)")
      .eq("organization_id", orgId)
      .gte("clock_in_at", zonedIso(`${range.start}T00:00`, tz))
      .lt("clock_in_at", zonedIso(`${dayAfter}T00:00`, tz))
      .order("clock_in_at", { ascending: false })
      .order("id")
      .range(offset, offset + PAGE - 1);
  const rows: NonNullable<Awaited<ReturnType<typeof query>>["data"]> = [];
  // The API answers at most a page at a time: a long period needs them all.
  for (let offset = 0; ; offset += PAGE) {
    const page = await query(offset);
    if (page.error) throw new Error(`time entries unavailable: ${page.error.message}`);
    rows.push(...page.data);
    if (page.data.length < PAGE) break;
  }

  const names = await supabase.rpc("member_names", { p_org: orgId });
  if (names.error) throw new Error(`member names unavailable: ${names.error.message}`);
  const byId = new Map(names.data.map((row) => [row.user_id, row.full_name]));
  const personName = (id: string) => byId.get(id) || formerMember;
  const jobNames = new Map(rows.map((row) => [row.job_id, row.jobs?.name ?? ""]));

  const totals = summarize(
    rows.map((row) => ({ userId: row.user_id, jobId: row.job_id, clockInAt: row.clock_in_at, clockOutAt: row.clock_out_at })),
    range,
    tz,
  )
    .map((total) => ({ ...total, name: personName(total.userId), job: jobNames.get(total.jobId)! }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.job.localeCompare(b.job));

  return { tz, range, rows, totals, personName };
}
