import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getActiveOrgId } from "@/lib/auth/active-org";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";

/** The job of the active company, or a 404. Every page under /jobs/[jobId] starts here. */
export const getJob = cache(async (jobId: string) => {
  const orgId = await getActiveOrgId();
  if (!isUuid(jobId)) notFound();
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("jobs")
    .select("*, contacts(id, name)")
    .eq("organization_id", orgId)
    .eq("id", jobId)
    .maybeSingle();
  if (error) throw new Error(`job unavailable: ${error.message}`);
  if (!data) notFound();
  return data;
});
