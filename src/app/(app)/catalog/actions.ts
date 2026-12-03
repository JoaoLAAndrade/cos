"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { createServerSupabase } from "@/lib/supabase/server";
import { type CatalogItemInput, catalogItemSchema, parseCatalogForm } from "@/lib/validation/catalog";
import { isUuid } from "@/lib/validation/crm";

const failed = (error: string) => ({ ok: false as const, error });

function columns(input: CatalogItemInput) {
  const parsed = catalogItemSchema.safeParse(input);
  if (!parsed.success) return null;
  const v = parsed.data;
  return {
    name: v.name,
    description: v.description,
    cost_type: v.costType,
    unit: v.unit,
    unit_cost_cents: v.unitCostCents,
    markup_bp: v.markupBp,
    cost_code_id: v.costCodeId,
    taxable: v.taxable,
    coverage_sqft_per_unit: v.coverageSqftPerUnit,
  };
}

export async function createCatalogItem(input: CatalogItemInput): Promise<ActionResult & { id?: string }> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "catalog.write");
  if (denied) return denied;
  const { orgId } = membership;
  const values = columns(input);
  if (!values) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("catalog_items")
    .insert({ ...values, organization_id: orgId })
    .select("id")
    .single();
  if (error) return failed("generic");
  revalidatePath("/catalog");
  return { ok: true, id: data.id };
}

async function update(
  itemId: string,
  values: NonNullable<ReturnType<typeof columns>> | { active: boolean },
): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "catalog.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(itemId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("catalog_items")
    .update(values)
    .eq("organization_id", orgId)
    .eq("id", itemId)
    .select("id");
  if (error) return failed("generic");
  if (data.length === 0) return failed("notFound");
  revalidatePath("/catalog");
  return { ok: true };
}

export async function updateCatalogItem(itemId: string, input: CatalogItemInput): Promise<ActionResult> {
  const denied = assertCapability(await getMembership(), "catalog.write");
  if (denied) return denied;
  const values = columns(input);
  return values ? update(itemId, values) : failed("invalidInput");
}

/** Items are never removed from here: estimates keep pointing at them. */
export async function setCatalogItemActive(itemId: string, active: boolean): Promise<ActionResult> {
  return update(itemId, { active: active === true });
}

export async function addItem(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const parsed = parseCatalogForm(form);
  if (!parsed.ok) return failed(parsed.error);
  const result = await createCatalogItem(parsed.input);
  // A new address closes and empties the "new item" form.
  if (result.ok) redirect(`/catalog?created=${result.id}`);
  return result;
}

export async function saveItem(itemId: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  const parsed = parseCatalogForm(form);
  return parsed.ok ? updateCatalogItem(itemId, parsed.input) : failed(parsed.error);
}

export async function toggleItem(itemId: string, active: boolean): Promise<ActionResult> {
  return setCatalogItemActive(itemId, active);
}
