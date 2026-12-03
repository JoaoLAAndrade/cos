import "server-only";
import { can } from "@/lib/auth/permissions";
import type { AppRole } from "@/lib/auth/members";
import { createServerSupabase } from "@/lib/supabase/server";

// Listed one by one: users cannot select storage_path, so "*" is refused.
const COLUMNS =
  "id, contact_id, kind, status, source, received_on, rejection_reason, legal_name, business_name, tax_classification, tin_type, tin_last4, signed_on, coverage, insurer, policy_number, expires_on, limit_cents";
const PAGE = 1000;

/** Every compliance document the role may read, newest first. Row level security hides W-9s from a PM. */
export async function listComplianceDocs(orgId: string, role: AppRole, contactId?: string) {
  const supabase = await createServerSupabase();
  const page = async (from: number) => {
    let query = supabase.from("contact_compliance_documents").select(COLUMNS).eq("organization_id", orgId);
    if (contactId) query = query.eq("contact_id", contactId);
    if (!can(role, "w9.manage")) query = query.eq("kind", "coi");
    const { data, error } = await query.order("received_on", { ascending: false }).order("created_at", { ascending: false }).order("id").range(from, from + PAGE - 1);
    if (error) throw new Error(`compliance documents unavailable: ${error.message}`);
    return data;
  };
  const docs = await page(0);
  // A truncated list would raise false alerts.
  for (let last = docs.length; last === PAGE; ) {
    const more = await page(docs.length);
    docs.push(...more);
    last = more.length;
  }
  return docs;
}

export type ListedDoc = Awaited<ReturnType<typeof listComplianceDocs>>[number];
