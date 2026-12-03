"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { canonicalHash } from "@/lib/documents/snapshot";
import { parseLocale } from "@/lib/locale";
import { addressLines, todayIn } from "@/lib/proposals/rules";
import { poLineAmount } from "@/lib/purchasing/rules";
import { buildPurchaseOrderSnapshot } from "@/lib/purchasing/snapshot";
import type { Database, Json } from "@/lib/supabase/database.types";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";
import { parsePoForm, parsePoLineForm, type PoInput, type PoLineInput, poLineSchema, poSchema } from "@/lib/validation/purchase-order";

type Tables = Database["public"]["Tables"];

const failed = (error: string) => ({ ok: false as const, error });
const done = () => {
  revalidatePath("/jobs", "layout");
  return { ok: true as const };
};

/** The database refuses a contact that is neither a sub nor a vendor. */
const orderError = (error: { code?: string }) => failed(error.code === "23514" || error.code === "23503" ? "vendorRequired" : "generic");

export async function createPurchaseOrder(jobId: string, input: PoInput): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "po.write");
  if (denied) return denied;
  const { orgId } = membership;
  const parsed = poSchema.safeParse(input);
  if (!isUuid(jobId) || !parsed.success) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const org = await supabase.from("organizations").select("document_language").eq("id", orgId).single();
  if (org.error) return failed("generic");
  // The number comes from the company counter (database trigger); users cannot send it.
  const row = {
    organization_id: orgId,
    job_id: jobId,
    contact_id: parsed.data.contactId,
    kind: parsed.data.kind,
    scope: parsed.data.scope,
    language: parseLocale(org.data.document_language),
  } as Tables["purchase_orders"]["Insert"];
  const { data, error } = await supabase.from("purchase_orders").insert(row).select("id").single();
  if (error) return orderError(error);
  revalidatePath("/jobs", "layout");
  redirect(`/jobs/${jobId}/purchase-orders/${data.id}`);
}

export async function newPurchaseOrder(jobId: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  const parsed = parsePoForm(form);
  return parsed.ok ? createPurchaseOrder(jobId, parsed.input) : failed(parsed.error);
}

/** The order of the active company, for someone who may write it. */
async function writable(poId: string) {
  const membership = await getMembership();
  if (assertCapability(membership, "po.write")) return failed("forbidden");
  const { orgId } = membership;
  if (!isUuid(poId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("purchase_orders").select("*").eq("organization_id", orgId).eq("id", poId).maybeSingle();
  if (error) return failed("generic");
  if (!data) return failed("notFound");
  return { ok: true as const, supabase, orgId, order: data };
}

/** The order, only if it can still change. */
async function draft(poId: string) {
  const context = await writable(poId);
  if (!context.ok) return context;
  return context.order.status === "draft" ? context : failed("poLocked");
}

export async function savePurchaseOrder(poId: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  const parsed = parsePoForm(form);
  if (!parsed.ok) return failed(parsed.error);
  const context = await draft(poId);
  if (!context.ok) return context;
  const { error } = await context.supabase
    .from("purchase_orders")
    .update({ contact_id: parsed.input.contactId, kind: parsed.input.kind, scope: parsed.input.scope || null })
    .eq("organization_id", context.orgId)
    .eq("id", poId);
  return error ? orderError(error) : done();
}

type Draft = Extract<Awaited<ReturnType<typeof draft>>, { ok: true }>;
type NewLine = Omit<Tables["purchase_order_lines"]["Insert"], "organization_id" | "purchase_order_id" | "sort_order">;

/** Out-of-range quantities or money surface as RangeError from the library. */
async function guarded(work: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof RangeError) return failed("tooLarge");
    throw error;
  }
}

async function insertLines({ supabase, orgId, order }: Draft, lines: NewLine[]): Promise<ActionResult> {
  const last = await supabase
    .from("purchase_order_lines")
    .select("sort_order")
    .eq("organization_id", orgId)
    .eq("purchase_order_id", order.id)
    .order("sort_order", { ascending: false })
    .limit(1);
  if (last.error) return failed("generic");
  const first = (last.data[0]?.sort_order ?? -1) + 1;
  const { error } = await supabase
    .from("purchase_order_lines")
    .insert(lines.map((line, i) => ({ ...line, organization_id: orgId, purchase_order_id: order.id, sort_order: first + i })));
  return error ? failed("generic") : done();
}

/** `lineId` null adds a line. */
export async function upsertPoLine(poId: string, lineId: string | null, input: PoLineInput): Promise<ActionResult> {
  const parsed = poLineSchema.safeParse(input);
  if (!parsed.success) return failed("invalidInput");
  const context = await draft(poId);
  if (!context.ok) return context;
  const v = parsed.data;
  return guarded(async () => {
    const values = {
      description: v.description,
      cost_type: v.costType,
      unit: v.unit,
      qty: v.qty,
      unit_cost_cents: v.unitCostCents,
      amount_cents: poLineAmount(v.qty, v.unitCostCents),
    };
    if (lineId === null) return insertLines(context, [values]);
    if (!isUuid(lineId)) return failed("invalidInput");
    const { data, error } = await context.supabase
      .from("purchase_order_lines")
      .update(values)
      .eq("organization_id", context.orgId)
      .eq("purchase_order_id", poId)
      .eq("id", lineId)
      .select("id");
    if (error) return failed("generic");
    return data.length ? done() : failed("notFound");
  });
}

export async function savePoLine(poId: string, lineId: string | null, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  const parsed = parsePoLineForm(form);
  return parsed.ok ? upsertPoLine(poId, lineId, parsed.input) : failed(parsed.error);
}

export async function deletePoLine(poId: string, lineId: string): Promise<ActionResult> {
  const context = await draft(poId);
  if (!context.ok) return context;
  if (!isUuid(lineId)) return failed("invalidInput");
  const { error } = await context.supabase
    .from("purchase_order_lines")
    .delete()
    .eq("organization_id", context.orgId)
    .eq("purchase_order_id", poId)
    .eq("id", lineId);
  return error ? failed("generic") : done();
}

/** Copies cost lines of the job's budget; the database function never returns a price. */
export async function addPoLinesFromBudget(poId: string, budgetLineIds: string[]): Promise<ActionResult> {
  if (budgetLineIds.length === 0) return failed("noSelection");
  if (!budgetLineIds.every(isUuid)) return failed("invalidInput");
  const context = await draft(poId);
  if (!context.ok) return context;
  const budget = await context.supabase.rpc("job_cost_budget", { p_job: context.order.job_id });
  if (budget.error) return failed("generic");
  const wanted = new Set(budgetLineIds);
  const picked = budget.data.filter((line) => wanted.has(line.budget_line_id));
  if (picked.length !== wanted.size) return failed("notFound");
  return guarded(() =>
    insertLines(
      context,
      picked.map((line) => {
        // A budget line without quantity has no unit cost.
        const unitCost = line.unit_cost_cents ?? 0;
        return {
          budget_line_id: line.budget_line_id,
          cost_type: line.cost_type,
          cost_code_id: line.cost_code_id,
          description: line.description,
          unit: line.unit,
          qty: line.qty,
          unit_cost_cents: unitCost,
          amount_cents: poLineAmount(line.qty, unitCost),
        };
      }),
    ),
  );
}

export async function addBudgetSelection(poId: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  return addPoLinesFromBudget(poId, form.getAll("budgetLineId").map(String));
}

/** Freezes the order. Everything is read as the user; the database compares the snapshot with its own rows. */
export async function sendPurchaseOrder(poId: string): Promise<ActionResult> {
  const context = await draft(poId);
  if (!context.ok) return context;
  const { supabase, orgId, order } = context;
  const [org, job, contact, lines] = await Promise.all([
    supabase.from("organizations").select("*").eq("id", orgId).single(),
    supabase.from("jobs").select("*").eq("organization_id", orgId).eq("id", order.job_id).single(),
    supabase.from("contacts").select("*").eq("organization_id", orgId).eq("id", order.contact_id).single(),
    supabase.from("purchase_order_lines").select("*").eq("organization_id", orgId).eq("purchase_order_id", poId)
      .order("sort_order").order("created_at").order("id"),
  ]);
  if (org.error || job.error || contact.error || lines.error) return failed("generic");
  if (contact.data.type !== "sub" && contact.data.type !== "vendor") return failed("vendorRequired");
  if (lines.data.length === 0) return failed("noLines");

  const snapshot = buildPurchaseOrderSnapshot({
    org: { name: org.data.name, address: org.data.address, phone: org.data.phone, license: org.data.license_number, logoPath: org.data.logo_path },
    vendor: { name: contact.data.name, address: addressLines(contact.data), email: contact.data.email, phone: contact.data.phone },
    job: { name: job.data.name, address: addressLines(job.data) },
    number: order.number,
    kind: order.kind,
    language: parseLocale(order.language),
    issuedOn: todayIn(org.data.timezone, new Date()),
    scope: order.scope,
    lines: lines.data.map((l) => ({
      description: l.description, qty: l.qty, unit: l.unit, unitCostCents: l.unit_cost_cents, amountCents: l.amount_cents, sortOrder: l.sort_order,
    })),
  });
  const { error } = await supabase.rpc("send_purchase_order", {
    p_po: poId,
    p_snapshot: snapshot as unknown as NonNullable<Json>,
    p_hash: canonicalHash(snapshot),
  });
  return error ? failed("generic") : done();
}

export async function voidPurchaseOrder(poId: string): Promise<ActionResult> {
  const context = await writable(poId);
  if (!context.ok) return context;
  const { data, error } = await context.supabase
    .from("purchase_orders")
    .update({ status: "void" })
    .eq("organization_id", context.orgId)
    .eq("id", poId)
    .in("status", ["draft", "sent", "accepted", "declined"])
    .select("id");
  if (error) return failed(error.message === "purchase_order_has_bills" ? "poHasBills" : "generic");
  return data.length ? done() : failed("poLocked");
}
