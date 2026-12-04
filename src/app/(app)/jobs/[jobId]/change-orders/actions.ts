"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { changeOrderInput, changeOrderSchema } from "@/lib/change-orders/rules";
import { snapshotOf } from "@/lib/change-orders/server";
import { buildChangeOrderSnapshot, canonicalHash } from "@/lib/documents/snapshot";
import { computeLine } from "@/lib/estimating/line";
import { parseLocale } from "@/lib/locale";
import { endOfDayIn } from "@/lib/proposals/rules";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Database, Json } from "@/lib/supabase/database.types";
import { createServerSupabase } from "@/lib/supabase/server";
import { generateToken, hashToken } from "@/lib/tokens";
import { isUuid } from "@/lib/validation/crm";
import { type LineInput, lineSchema, parseLineForm } from "@/lib/validation/estimate";

type Tables = Database["public"]["Tables"];

const failed = (error: string) => ({ ok: false as const, error });
const done = () => {
  revalidatePath("/jobs", "layout");
  return { ok: true as const };
};

const readOrder = (form: FormData) =>
  changeOrderSchema.safeParse({ title: String(form.get("title") ?? ""), description: String(form.get("description") ?? "") });

export async function createChangeOrder(jobId: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "sales.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(jobId)) return failed("invalidInput");
  const parsed = readOrder(form);
  if (!parsed.success) return failed("titleRequired");
  const supabase = await createServerSupabase();
  const [org, budget, job] = await Promise.all([
    supabase.from("organizations").select("document_language").eq("id", orgId).single(),
    supabase.from("budgets").select("id").eq("organization_id", orgId).eq("job_id", jobId).limit(1),
    supabase.from("jobs").select("status").eq("organization_id", orgId).eq("id", jobId).maybeSingle(),
  ]);
  if (org.error || budget.error || job.error) return failed("generic");
  if (!job.data) return failed("notFound");
  if (budget.data.length === 0 || (job.data.status !== "sold" && job.data.status !== "in_progress")) return failed("jobNotSold");
  // The number comes from the company counter (database trigger); users cannot send it.
  const row = {
    organization_id: orgId,
    job_id: jobId,
    ...parsed.data,
    language: parseLocale(org.data.document_language),
  } as Tables["change_orders"]["Insert"];
  const { data, error } = await supabase.from("change_orders").insert(row).select("id").single();
  if (error) return failed("generic");
  revalidatePath("/jobs", "layout");
  redirect(`/jobs/${jobId}/change-orders/${data.id}`);
}

/** The change order, only if it can still change: a draft of the active company. */
async function draft(coId: string) {
  const membership = await getMembership();
  if (assertCapability(membership, "sales.write")) return failed("forbidden");
  const { orgId } = membership;
  if (!isUuid(coId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("change_orders").select("id, status").eq("organization_id", orgId).eq("id", coId).maybeSingle();
  if (error) return failed("generic");
  if (!data) return failed("notFound");
  if (data.status !== "draft") return failed("coLocked");
  return { ok: true as const, supabase, orgId };
}

export async function saveChangeOrder(coId: string, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "sales.write");
  if (denied) return denied;
  const parsed = readOrder(form);
  if (!parsed.success) return failed("titleRequired");
  const context = await draft(coId);
  if (!context.ok) return context;
  const { error } = await context.supabase.from("change_orders").update(parsed.data).eq("organization_id", context.orgId).eq("id", coId);
  return error ? failed("generic") : done();
}

/** The quantity and money columns, calculated here and never taken from the browser. There are no rooms. */
function calculated(line: Pick<LineInput, "unit" | "manualQty" | "unitCostCents" | "markupBp">) {
  const r = computeLine({ ...line, qtyMode: "manual" }, null, null);
  return {
    qty_mode: r.qtyMode,
    manual_qty: r.manualQty,
    qty: r.qty,
    unit_price_cents: r.unitPriceCents,
    cost_cents: r.costCents,
    price_cents: r.priceCents,
  };
}

/** Out-of-range quantities or money surface as RangeError from the library. */
async function guarded(work: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof RangeError) return failed("tooLarge");
    throw error;
  }
}

type NewLine = Omit<Tables["change_order_lines"]["Insert"], "organization_id" | "change_order_id" | "sort_order">;

async function insertLine({ supabase, orgId }: Extract<Awaited<ReturnType<typeof draft>>, { ok: true }>, coId: string, line: NewLine) {
  const count = await supabase
    .from("change_order_lines")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("change_order_id", coId);
  const { error } = await supabase
    .from("change_order_lines")
    .insert({ ...line, organization_id: orgId, change_order_id: coId, sort_order: count.count ?? 0 });
  return error ? failed("generic") : done();
}

export async function addCoLineFromCatalog(coId: string, catalogItemId: string): Promise<ActionResult> {
  const context = await draft(coId);
  if (!context.ok) return context;
  if (!isUuid(catalogItemId)) return failed("invalidInput");
  const { data: item, error } = await context.supabase
    .from("catalog_items")
    .select("*")
    .eq("organization_id", context.orgId)
    .eq("id", catalogItemId)
    .eq("active", true)
    .maybeSingle();
  if (error) return failed("generic");
  if (!item) return failed("notFound");
  return guarded(() =>
    insertLine(context, coId, {
      catalog_item_id: item.id,
      cost_type: item.cost_type,
      cost_code_id: item.cost_code_id,
      description: item.name,
      unit: item.unit,
      unit_cost_cents: item.unit_cost_cents,
      markup_bp: item.markup_bp,
      taxable: item.taxable,
      // Start from one unit and let the user type.
      ...calculated({ unit: item.unit, manualQty: 1, unitCostCents: item.unit_cost_cents, markupBp: item.markup_bp }),
    }),
  );
}

/** `lineId` null adds a line. */
export async function upsertCoLine(coId: string, lineId: string | null, input: LineInput): Promise<ActionResult> {
  const parsed = lineSchema.safeParse(input);
  if (!parsed.success) return failed("invalidInput");
  const context = await draft(coId);
  if (!context.ok) return context;
  const v = parsed.data;

  return guarded(async () => {
    const values = {
      description: v.description,
      cost_type: v.costType,
      unit: v.unit,
      unit_cost_cents: v.unitCostCents,
      markup_bp: v.markupBp,
      taxable: v.taxable,
      ...calculated(v),
    };
    if (lineId === null) return insertLine(context, coId, values);
    if (!isUuid(lineId)) return failed("invalidInput");
    const { data, error } = await context.supabase
      .from("change_order_lines")
      .update(values)
      .eq("organization_id", context.orgId)
      .eq("change_order_id", coId)
      .eq("id", lineId)
      .select("id");
    if (error) return failed("generic");
    return data.length ? done() : failed("notFound");
  });
}

export async function saveCoLine(coId: string, lineId: string | null, _: ActionResult | null, form: FormData): Promise<ActionResult> {
  const parsed = parseLineForm(form);
  return parsed.ok ? upsertCoLine(coId, lineId, parsed.input) : failed(parsed.error);
}

export async function deleteCoLine(coId: string, lineId: string): Promise<ActionResult> {
  const context = await draft(coId);
  if (!context.ok) return context;
  if (!isUuid(lineId)) return failed("invalidInput");
  const { error } = await context.supabase
    .from("change_order_lines")
    .delete()
    .eq("organization_id", context.orgId)
    .eq("change_order_id", coId)
    .eq("id", lineId);
  return error ? failed("generic") : done();
}

/** Only a draft: row level security refuses anything already sent, whatever the caller asks. */
export async function deleteChangeOrder(coId: string): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "sales.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(coId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("change_orders")
    .delete()
    .eq("organization_id", orgId)
    .eq("id", coId)
    .eq("status", "draft")
    .select("job_id");
  if (error) return failed("generic");
  if (!data.length) return failed("coLocked");
  revalidatePath("/jobs", "layout");
  redirect(`/jobs/${data[0].job_id}/change-orders`);
}

/**
 * Freezes a draft and makes its public link. For a change order already sent, only
 * the link is replaced: what the client sees stays the same. The address is
 * returned only here: the database keeps just the hash of the token.
 */
export async function sendChangeOrder(coId: string): Promise<ActionResult & { url?: string }> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "sales.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(coId)) return failed("invalidInput");

  // Everything is read as the user, so another company's change order is not found.
  const supabase = await createServerSupabase();
  const found = await supabase.from("change_orders").select("*").eq("organization_id", orgId).eq("id", coId).maybeSingle();
  if (found.error) return failed("generic");
  if (!found.data) return failed("notFound");
  const order = found.data;
  if (order.status !== "draft" && order.status !== "sent") return failed("notOpen");

  const [org, job, lines] = await Promise.all([
    supabase.from("organizations").select("*").eq("id", orgId).single(),
    supabase.from("jobs").select("*, contacts(*)").eq("organization_id", orgId).eq("id", order.job_id).single(),
    supabase.from("change_order_lines").select("*").eq("organization_id", orgId).eq("change_order_id", coId).order("sort_order").order("created_at").order("id"),
  ]);
  if (org.error || job.error || lines.error || !job.data.contacts) return failed("generic");
  if (job.data.status !== "sold" && job.data.status !== "in_progress") return failed("jobNotSold");
  if (lines.data.length === 0) return failed("noLines");

  const token = generateToken();
  const link = (validUntil: string) => ({
    status: "sent" as const,
    public_token_hash: hashToken(token),
    expires_at: endOfDayIn(validUntil, org.data.timezone).toISOString(),
  });

  let changes: Tables["change_orders"]["Update"];
  if (order.status === "draft") {
    const snapshot = buildChangeOrderSnapshot(
      changeOrderInput(
        { org: org.data, contact: job.data.contacts, job: job.data, order, lines: lines.data },
        order.number,
        new Date(),
      ),
    );
    changes = {
      ...link(snapshot.validUntil),
      language: snapshot.language,
      snapshot: snapshot as unknown as NonNullable<Json>,
      document_hash: canonicalHash(snapshot),
    };
  } else {
    changes = link(snapshotOf(order).validUntil);
    if (Date.parse(changes.expires_at!) <= Date.now()) return failed("expired");
  }

  const saved = await createAdminSupabase()
    .from("change_orders")
    .update(changes)
    .eq("organization_id", orgId)
    .eq("id", coId)
    .eq("status", order.status)
    // Refused if the change order was edited while the document was being made.
    .eq("updated_at", order.updated_at)
    .select("id");
  revalidatePath("/jobs", "layout");
  if (saved.error || saved.data.length === 0) return failed("generic");
  return { ok: true, url: `${(await headers()).get("origin") ?? ""}/co/${token}` };
}

export async function revokeChangeOrder(coId: string): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "sales.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(coId)) return failed("invalidInput");
  const { data, error } = await createAdminSupabase()
    .from("change_orders")
    .update({ status: "revoked" })
    .eq("organization_id", orgId)
    .eq("id", coId)
    .eq("status", "sent")
    .select("id");
  if (error) return failed("generic");
  revalidatePath("/jobs", "layout");
  return data.length ? { ok: true } : failed("notOpen");
}
