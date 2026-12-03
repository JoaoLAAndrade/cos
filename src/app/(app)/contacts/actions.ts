"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { createServerSupabase } from "@/lib/supabase/server";
import { type ContactInput, contactSchema, isUuid, parseContactForm } from "@/lib/validation/crm";

const failed = (error: string) => ({ ok: false as const, error });

function columns(input: ContactInput) {
  const parsed = contactSchema.safeParse(input);
  if (!parsed.success) return null;
  const v = parsed.data;
  return {
    type: v.type,
    name: v.name,
    company_name: v.companyName,
    email: v.email,
    phone: v.phone,
    address_line1: v.addressLine1,
    address_line2: v.addressLine2,
    city: v.city,
    state: v.state,
    zip: v.zip,
    notes: v.notes,
  };
}

export async function createContact(input: ContactInput): Promise<ActionResult & { id?: string }> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "contacts.write");
  if (denied) return denied;
  const { orgId } = membership;
  const values = columns(input);
  if (!values) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("contacts")
    .insert({ ...values, organization_id: orgId })
    .select("id")
    .single();
  if (error) return failed("generic");
  revalidatePath("/contacts");
  return { ok: true, id: data.id };
}

export async function updateContact(contactId: string, input: ContactInput): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "contacts.write");
  if (denied) return denied;
  const { orgId } = membership;
  const values = columns(input);
  if (!values || !isUuid(contactId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("contacts")
    .update(values)
    .eq("organization_id", orgId)
    .eq("id", contactId)
    .select("id");
  // The database lets only the office take the sub type away: it would lift the payment block.
  if (error) return failed(error.message.includes("subcontractor") ? "subTypeLocked" : "generic");
  if (data.length === 0) return failed("notFound");
  revalidatePath("/contacts", "layout");
  return { ok: true };
}

export async function addContact(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const parsed = parseContactForm(form);
  if (!parsed.ok) return failed(parsed.error);
  const result = await createContact(parsed.input);
  if (result.ok) redirect(`/contacts/${result.id}`);
  return result;
}

export async function saveContact(contactId: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  const parsed = parseContactForm(form);
  return parsed.ok ? updateContact(contactId, parsed.input) : failed(parsed.error);
}
