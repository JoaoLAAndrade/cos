"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { canManageCompany } from "@/lib/auth/members";
import { discardReceipt, removeJobFile } from "@/lib/files/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";
import { type ExpenseInput, expenseSchema } from "@/lib/validation/expense";

const failed = (error: string) => ({ ok: false as const, error });

/** The receipt, if any, was already uploaded by the browser; it is thrown away when the expense is refused. */
export async function createExpense(jobId: string, input: ExpenseInput, receiptFileId: string | null): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "expenses.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(jobId) || (receiptFileId !== null && !isUuid(receiptFileId))) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const parsed = expenseSchema.safeParse(input);
  const saved = parsed.success
    ? // The database refuses a job, vendor, cost code or receipt of another company.
      await supabase.from("job_expenses").insert({
        organization_id: orgId,
        job_id: jobId,
        spent_on: parsed.data.spentOn,
        vendor_id: parsed.data.vendorId,
        cost_type: parsed.data.costType,
        cost_code_id: parsed.data.costCodeId,
        description: parsed.data.description,
        amount_cents: parsed.data.amountCents,
        receipt_file_id: receiptFileId,
      })
    : null;
  if (!saved || saved.error) {
    if (receiptFileId) await discardReceipt(supabase, orgId, jobId, receiptFileId);
    return failed(saved ? "generic" : "invalidInput");
  }
  revalidatePath("/jobs", "layout");
  return { ok: true };
}

export async function deleteExpense(expenseId: string): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "expenses.write");
  if (denied) return denied;
  const { orgId, role } = membership;
  if (!canManageCompany(role)) return failed("forbidden");
  if (!isUuid(expenseId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("job_expenses")
    .delete()
    .eq("organization_id", orgId)
    .eq("id", expenseId)
    .select("receipt_file_id");
  if (error) return failed("generic");
  if (!data.length) return failed("notFound");
  if (data[0].receipt_file_id) await removeJobFile(supabase, orgId, data[0].receipt_file_id);
  revalidatePath("/jobs", "layout");
  return { ok: true };
}
