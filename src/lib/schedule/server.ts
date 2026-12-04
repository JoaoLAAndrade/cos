import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";

/** The tasks of one person that can still matter from `today` on, in the shape of the task cards. */
export async function loadMyTasks(orgId: string, userId: string, today: string) {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("tasks")
    .select("*, jobs(name)")
    .eq("organization_id", orgId)
    .eq("assignee_user_id", userId)
    // Old finished tasks stay out of the answer.
    .or(`status.neq.done,start_on.gte.${today},due_on.gte.${today}`)
    .order("sort_order")
    .order("created_at")
    .order("id");
  if (error) throw new Error(`tasks unavailable: ${error.message}`);
  return data.map((row) => ({
    id: row.id,
    jobId: row.job_id,
    jobName: row.jobs?.name,
    title: row.title,
    notes: row.notes,
    status: row.status,
    startOn: row.start_on,
    dueOn: row.due_on,
  }));
}

export type MyTask = Awaited<ReturnType<typeof loadMyTasks>>[number];
