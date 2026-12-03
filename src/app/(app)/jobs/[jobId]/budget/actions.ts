"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";

const failed = (error: string): ActionResult => ({ ok: false, error });

/** Notes are the only part of a budget a person can change; money changes through change orders. */
export async function saveBudgetNote(lineId: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "sales.write");
  if (denied) return denied;
  const { orgId } = membership;
  const notes = String(form.get("notes") ?? "").trim();
  if (!isUuid(lineId)) return failed("generic");
  if (notes.length > 2000) return failed("noteTooLong");
  const { data, error } = await (await createServerSupabase())
    .from("budget_lines")
    .update({ notes: notes || null })
    .eq("organization_id", orgId)
    .eq("id", lineId)
    .select("id");
  if (error || data.length === 0) return failed("generic");
  revalidatePath("/jobs", "layout");
  return { ok: true };
}
