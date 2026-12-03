"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { type OrgSettingsInput, orgSettingsSchema, parseOrgSettingsForm } from "@/lib/settings/org";
import { createServerSupabase } from "@/lib/supabase/server";

const failed = (error: string): ActionResult => ({ ok: false, error });
const LOGO_EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg" };
const MAX_LOGO_BYTES = 1024 * 1024;

export async function updateOrganization(input: OrgSettingsInput): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "company.manage");
  if (denied) return denied;
  const { orgId } = membership;
  const parsed = orgSettingsSchema.safeParse(input);
  if (!parsed.success) return failed("invalidInput");
  const v = parsed.data;

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("organizations")
    .update({
      name: v.name,
      address: v.address,
      phone: v.phone,
      license_number: v.licenseNumber,
      timezone: v.timezone,
      document_language: v.documentLanguage,
      sales_tax_enabled: v.salesTaxEnabled,
      sales_tax_bp: v.salesTaxBp,
      default_deposit_bp: v.defaultDepositBp,
      proposal_valid_days: v.proposalValidDays,
      proposal_terms: v.proposalTerms,
      payment_instructions: v.paymentInstructions,
    })
    .eq("id", orgId)
    .select("id");
  if (error) return failed("generic");
  if (data.length === 0) return failed("forbidden");
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function saveSettings(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const parsed = parseOrgSettingsForm(form);
  return parsed.ok ? updateOrganization(parsed.input) : failed(parsed.error);
}

export async function uploadLogo(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "company.manage");
  if (denied) return denied;
  const { orgId } = membership;
  const file = form.get("logo");
  if (!(file instanceof File) || file.size === 0) return failed("logoMissing");
  const extension = LOGO_EXTENSIONS[file.type];
  if (!extension) return failed("logoType");
  if (file.size > MAX_LOGO_BYTES) return failed("logoSize");

  const supabase = await createServerSupabase();
  const previous = await supabase.from("organizations").select("logo_path").eq("id", orgId).single();
  if (previous.error) return failed("generic");

  // A new name each time, so no browser or signed link keeps showing the old image.
  const path = `${orgId}/logo-${crypto.randomUUID()}.${extension}`;
  const bucket = supabase.storage.from("logos");
  if ((await bucket.upload(path, file, { contentType: file.type })).error) return failed("generic");
  const saved = await supabase.from("organizations").update({ logo_path: path }).eq("id", orgId).select("id");
  if (saved.error || saved.data.length === 0) {
    await bucket.remove([path]);
    return failed("generic");
  }
  if (previous.data.logo_path) await bucket.remove([previous.data.logo_path]);
  revalidatePath("/settings");
  return { ok: true };
}
