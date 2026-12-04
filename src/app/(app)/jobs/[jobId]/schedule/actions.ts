"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";
import { TASK_STATUSES, type TaskInput, type TaskStatus, taskSchema } from "@/lib/validation/task";

const failed = (error: string) => ({ ok: false as const, error });

const ERROR_BY_FIELD: Record<string, string> = { title: "titleRequired", startOn: "invalidDates", dueOn: "invalidDates" };

function revalidate() {
  revalidatePath("/jobs", "layout");
  revalidatePath("/my-week");
  revalidatePath("/");
}

/** Creates a task on the job, or changes `taskId`. */
export async function upsertTask(jobId: string, taskId: string | null, input: TaskInput): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "tasks.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(jobId) || (taskId !== null && !isUuid(taskId))) return failed("invalidInput");
  const parsed = taskSchema.safeParse(input);
  if (!parsed.success) return failed(ERROR_BY_FIELD[String(parsed.error.issues[0].path[0])] ?? "invalidInput");
  const task = parsed.data;
  const values = {
    title: task.title,
    notes: task.notes,
    status: task.status,
    start_on: task.startOn,
    due_on: task.dueOn,
    assignee_user_id: task.assigneeUserId,
    assignee_contact_id: task.assigneeContactId,
  };
  const supabase = await createServerSupabase();
  // The database refuses a job or assignee of another company, and a contact that is not a sub.
  const { data, error } = taskId
    ? await supabase.from("tasks").update(values).eq("organization_id", orgId).eq("job_id", jobId).eq("id", taskId).select("id")
    : await supabase.from("tasks").insert({ organization_id: orgId, job_id: jobId, ...values }).select("id");
  if (error) return failed("generic");
  if (!data.length) return failed("notFound");
  revalidate();
  return { ok: true };
}

export async function setTaskStatus(taskId: string, status: TaskStatus): Promise<ActionResult> {
  const membership = await getMembership();
  const { orgId, role } = membership;
  // The field role has no tasks.write: row level security limits it to its own tasks.
  if (role !== "field" && !can(role, "tasks.write")) return failed("forbidden");
  if (!isUuid(taskId) || !TASK_STATUSES.includes(status)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("tasks").update({ status }).eq("organization_id", orgId).eq("id", taskId).select("id");
  if (error) return failed("generic");
  if (!data.length) return failed("forbidden");
  revalidate();
  return { ok: true };
}

export async function deleteTask(taskId: string): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "tasks.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(taskId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("tasks").delete().eq("organization_id", orgId).eq("id", taskId).select("id");
  if (error) return failed("generic");
  if (!data.length) return failed("notFound");
  revalidate();
  return { ok: true };
}
