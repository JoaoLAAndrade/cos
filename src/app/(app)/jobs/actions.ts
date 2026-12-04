"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import type { Database } from "@/lib/supabase/database.types";
import { createServerSupabase } from "@/lib/supabase/server";
import {
  isUuid,
  JOB_STATUSES,
  type JobInput,
  jobSchema,
  parseJobForm,
  parseWaiverDetailsForm,
  type WaiverDetailsInput,
  waiverDetailsSchema,
} from "@/lib/validation/crm";

type JobStatus = Database["public"]["Enums"]["job_status"];

const failed = (error: string) => ({ ok: false as const, error });
const FOREIGN_KEY_VIOLATION = "23503";

const waiverColumns = (v: ReturnType<typeof waiverDetailsSchema.parse>) => ({
  property_city: v.propertyCity,
  property_county: v.propertyCounty,
  property_owner_name: v.propertyOwnerName,
  hired_by_name: v.hiredByName,
  property_legal_description: v.propertyLegalDescription,
});

export async function createJob(input: JobInput): Promise<ActionResult & { id?: string }> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "jobs.write");
  if (denied) return denied;
  const { orgId } = membership;
  const parsed = jobSchema.safeParse(input);
  if (!parsed.success) return failed("invalidInput");
  const v = parsed.data;
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("jobs")
    .insert({
      organization_id: orgId,
      customer_id: v.customerId,
      name: v.name,
      deposit_bp: v.depositBp,
      start_date: v.startDate,
      end_date: v.endDate,
      address_line1: v.addressLine1,
      address_line2: v.addressLine2,
      city: v.city,
      state: v.state,
      zip: v.zip,
      ...waiverColumns(v),
    })
    .select("id")
    .single();
  // The composite foreign key refuses a customer of another company.
  if (error) return failed(error.code === FOREIGN_KEY_VIOLATION ? "customerRequired" : "generic");
  revalidatePath("/jobs");
  return { ok: true, id: data.id };
}

export async function updateJobStatus(jobId: string, status: JobStatus): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "jobs.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(jobId) || !JOB_STATUSES.includes(status)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("jobs")
    .update({ status })
    .eq("organization_id", orgId)
    .eq("id", jobId)
    .select("id");
  if (error) return failed("generic");
  if (data.length === 0) return failed("notFound");
  revalidatePath("/jobs", "layout");
  return { ok: true };
}

export async function updateJobWaiverDetails(jobId: string, input: WaiverDetailsInput): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "jobs.write");
  if (denied) return denied;
  const { orgId } = membership;
  const parsed = waiverDetailsSchema.safeParse(input);
  if (!isUuid(jobId) || !parsed.success) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("jobs")
    .update(waiverColumns(parsed.data))
    .eq("organization_id", orgId)
    .eq("id", jobId)
    .select("id");
  if (error) return failed("generic");
  if (data.length === 0) return failed("notFound");
  revalidatePath(`/jobs/${jobId}`);
  return { ok: true };
}

export async function saveJobWaiverDetails(jobId: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  const parsed = parseWaiverDetailsForm(form);
  if (!parsed.ok) return failed(parsed.error);
  return updateJobWaiverDetails(jobId, parsed.input);
}

export async function addJob(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const parsed = parseJobForm(form);
  if (!parsed.ok) return failed(parsed.error);
  const result = await createJob(parsed.input);
  if (result.ok) redirect(`/jobs/${result.id}`);
  return result;
}

export async function saveJobStatus(jobId: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  return updateJobStatus(jobId, String(form.get("status")) as JobStatus);
}
