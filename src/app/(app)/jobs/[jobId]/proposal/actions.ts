"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { buildProposalSnapshot, canonicalHash } from "@/lib/documents/snapshot";
import { endOfDayIn, proposalInput } from "@/lib/proposals/rules";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { createServerSupabase } from "@/lib/supabase/server";
import { generateToken, hashToken } from "@/lib/tokens";
import { isUuid } from "@/lib/validation/crm";

const failed = (error: string) => ({ ok: false as const, error });

/**
 * Freezes the estimate into a proposal and makes its public link. Any link of the
 * job that is still open stops working. The address is returned only here: the
 * database keeps just the hash of the token.
 */
export async function generateProposal(estimateId: string): Promise<ActionResult & { url?: string }> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "sales.write");
  if (denied) return denied;
  const { orgId, userId } = membership;
  if (!isUuid(estimateId)) return failed("invalidInput");

  // Everything is read as the user, so another company's estimate is not found.
  const supabase = await createServerSupabase();
  const estimate = await supabase
    .from("estimates")
    .select("id, job_id, number, version, status")
    .eq("organization_id", orgId)
    .eq("id", estimateId)
    .maybeSingle();
  if (estimate.error) return failed("generic");
  if (!estimate.data) return failed("notFound");
  const { job_id: jobId, number, version, status } = estimate.data;
  if (status !== "draft" && status !== "sent") return failed("closedEstimate");

  const [newer, org, job, areas, lines, budget] = await Promise.all([
    supabase.from("estimates").select("id").eq("organization_id", orgId).eq("number", number).gt("version", version).limit(1),
    supabase.from("organizations").select("*").eq("id", orgId).single(),
    supabase.from("jobs").select("*, contacts(*)").eq("organization_id", orgId).eq("id", jobId).single(),
    supabase.from("estimate_areas").select("*").eq("organization_id", orgId).eq("estimate_id", estimateId),
    supabase.from("estimate_lines").select("*").eq("organization_id", orgId).eq("estimate_id", estimateId).order("sort_order").order("created_at"),
    supabase.from("budgets").select("id").eq("organization_id", orgId).eq("job_id", jobId).limit(1),
  ]);
  if (newer.error || org.error || job.error || areas.error || lines.error || budget.error || !job.data.contacts) return failed("generic");
  if (newer.data.length > 0) return failed("oldVersion");
  if (budget.data.length > 0) return failed("alreadySold");
  if (lines.data.length === 0) return failed("noLines");

  const admin = createAdminSupabase();
  const next = await admin.rpc("next_document_number", { p_org: orgId, p_kind: "proposal" });
  if (next.error) return failed("generic");

  const snapshot = buildProposalSnapshot(
    proposalInput(
      {
        org: org.data,
        contact: job.data.contacts,
        job: job.data,
        estimate: { id: estimateId, number, version },
        areas: areas.data,
        lines: lines.data,
      },
      next.data,
      new Date(),
    ),
  );

  const revoked = await admin.from("proposals").update({ status: "revoked" }).eq("organization_id", orgId).eq("job_id", jobId).eq("status", "sent");
  if (revoked.error) return failed("generic");

  const token = generateToken();
  const { error } = await admin.from("proposals").insert({
    organization_id: orgId,
    job_id: jobId,
    estimate_id: estimateId,
    number: snapshot.number,
    language: snapshot.language,
    snapshot: snapshot as unknown as NonNullable<Json>,
    document_hash: canonicalHash(snapshot),
    public_token_hash: hashToken(token),
    expires_at: endOfDayIn(snapshot.validUntil, org.data.timezone).toISOString(),
    created_by: userId,
  });
  revalidatePath("/jobs", "layout");
  if (error) return failed("generic");
  return { ok: true, url: `${(await headers()).get("origin") ?? ""}/p/${token}` };
}

export async function revokeProposal(id: string): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "sales.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(id)) return failed("invalidInput");
  const { data, error } = await createAdminSupabase()
    .from("proposals")
    .update({ status: "revoked" })
    .eq("organization_id", orgId)
    .eq("id", id)
    .eq("status", "sent")
    .select("id");
  if (error) return failed("generic");
  revalidatePath("/jobs", "layout");
  return data.length ? { ok: true } : failed("notOpen");
}
