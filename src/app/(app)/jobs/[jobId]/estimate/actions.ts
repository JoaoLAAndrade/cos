"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { assertCapability, getMembership } from "@/lib/auth/active-org";
import { computeLine, defaultQtyMode, type RoomSize } from "@/lib/estimating/line";
import type { Database } from "@/lib/supabase/database.types";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";
import { type AreaInput, areaSchema, type LineInput, lineSchema, parseAreaForm, parseLineForm } from "@/lib/validation/estimate";

type Tables = Database["public"]["Tables"];
type Area = Tables["estimate_areas"]["Row"];
type Line = Tables["estimate_lines"]["Row"];

const failed = (error: string) => ({ ok: false as const, error });
const done = () => {
  // The job status can change too, so the whole jobs section is refreshed.
  revalidatePath("/jobs", "layout");
  return { ok: true as const };
};

/** The estimate, only if it can still change: a draft that is the newest version of its number. */
async function editable(estimateId: string) {
  const membership = await getMembership();
  if (assertCapability(membership, "sales.write")) return failed("forbidden");
  const { orgId } = membership;
  if (!isUuid(estimateId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("estimates")
    .select("id, job_id, number, version, status")
    .eq("organization_id", orgId)
    .eq("id", estimateId)
    .maybeSingle();
  if (error) return failed("generic");
  if (!data) return failed("notFound");
  const newer = await supabase
    .from("estimates")
    .select("id")
    .eq("organization_id", orgId)
    .eq("number", data.number)
    .gt("version", data.version)
    .limit(1);
  if (newer.error) return failed("generic");
  if (data.status !== "draft" || newer.data.length > 0) return failed("readOnly");
  return { ok: true as const, supabase, orgId, estimate: data };
}

type Editable = Extract<Awaited<ReturnType<typeof editable>>, { ok: true }>;

/** The estimate that owns an area or a line, ready to change. */
async function editableOf(table: "estimate_areas" | "estimate_lines", id: string) {
  const membership = await getMembership();
  if (assertCapability(membership, "sales.write")) return failed("forbidden");
  const { orgId } = membership;
  if (!isUuid(id)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from(table)
    .select("estimate_id")
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (error) return failed("generic");
  return data ? editable(data.estimate_id) : failed("notFound");
}

const roomSize = (area: Pick<Area, "length_ft" | "width_ft" | "sqft" | "waste_bp">): RoomSize => ({
  lengthFt: area.length_ft,
  widthFt: area.width_ft,
  sqft: area.sqft,
  wasteBp: area.waste_bp,
});

async function findRoom({ supabase, orgId, estimate }: Editable, areaId: string) {
  if (!isUuid(areaId)) return null;
  const { data } = await supabase
    .from("estimate_areas")
    .select("*")
    .eq("organization_id", orgId)
    .eq("estimate_id", estimate.id)
    .eq("id", areaId)
    .maybeSingle();
  return data;
}

/** The coverage of the catalog item, if the line is still sold in the item's unit. */
async function coverageOf({ supabase, orgId }: Editable, line: Pick<Line, "catalog_item_id" | "unit">) {
  if (!line.catalog_item_id) return null;
  const { data, error } = await supabase
    .from("catalog_items")
    .select("unit, coverage_sqft_per_unit")
    .eq("organization_id", orgId)
    .eq("id", line.catalog_item_id)
    .single();
  if (error) throw new Error(`catalog item unavailable: ${error.message}`);
  return data.unit === line.unit ? data.coverage_sqft_per_unit : null;
}

/** The quantity and money columns of a line, calculated here and never taken from the browser. */
function calculated(
  line: Pick<Line, "unit" | "qty_mode" | "manual_qty" | "unit_cost_cents" | "markup_bp">,
  room: Area | null,
  coverage: number | null,
) {
  const r = computeLine(
    {
      unit: line.unit,
      qtyMode: line.qty_mode as LineInput["qtyMode"],
      manualQty: line.manual_qty,
      unitCostCents: line.unit_cost_cents,
      markupBp: line.markup_bp,
    },
    room && roomSize(room),
    coverage,
  );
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

export async function createEstimate(jobId: string): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "sales.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(jobId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  const existing = await supabase.from("estimates").select("id").eq("organization_id", orgId).eq("job_id", jobId).limit(1);
  if (existing.error) return failed("generic");
  if (existing.data.length === 0) {
    // The number comes from the company counter (database trigger); users cannot send it.
    const row = { organization_id: orgId, job_id: jobId } as Tables["estimates"]["Insert"];
    const { error } = await supabase.from("estimates").insert(row);
    if (error) return failed("generic");
  }
  const status = await supabase
    .from("jobs")
    .update({ status: "estimating" })
    .eq("organization_id", orgId)
    .eq("id", jobId)
    .eq("status", "lead");
  if (status.error) return failed("generic");
  return done();
}

export async function upsertArea(estimateId: string, areaId: string | null, input: AreaInput): Promise<ActionResult> {
  const parsed = areaSchema.safeParse(input);
  if (!parsed.success) return failed("invalidInput");
  const context = await editable(estimateId);
  if (!context.ok) return context;
  const { supabase, orgId, estimate } = context;
  const v = parsed.data;
  const values = { name: v.name, length_ft: v.lengthFt, width_ft: v.widthFt, sqft: v.sqft, waste_bp: v.wasteBp };

  return guarded(async () => {
    if (areaId === null) {
      const count = await supabase
        .from("estimate_areas")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", orgId)
        .eq("estimate_id", estimate.id);
      const { error } = await supabase
        .from("estimate_areas")
        .insert({ ...values, organization_id: orgId, estimate_id: estimate.id, sort_order: count.count ?? 0 });
      return error ? failed("generic") : done();
    }

    const room = await findRoom(context, areaId);
    if (!room) return failed("notFound");
    const lines = await supabase
      .from("estimate_lines")
      .select("*")
      .eq("organization_id", orgId)
      .eq("area_id", room.id);
    if (lines.error) return failed("generic");
    // Calculate everything first, so a value out of range saves nothing.
    const updates = await Promise.all(
      lines.data.map(async (line) => ({
        id: line.id,
        values: calculated(line, { ...room, ...values }, await coverageOf(context, line)),
      })),
    );
    const saved = await supabase.from("estimate_areas").update(values).eq("organization_id", orgId).eq("id", room.id);
    if (saved.error) return failed("generic");
    for (const update of updates) {
      const { error } = await supabase.from("estimate_lines").update(update.values).eq("organization_id", orgId).eq("id", update.id);
      if (error) return failed("generic");
    }
    return done();
  });
}

/** The items of the room stay in the estimate, outside any room, with the quantity they had. */
export async function deleteArea(areaId: string): Promise<ActionResult> {
  const context = await editableOf("estimate_areas", areaId);
  if (!context.ok) return context;
  const { supabase, orgId } = context;
  const lines = await supabase.from("estimate_lines").select("id, qty").eq("organization_id", orgId).eq("area_id", areaId);
  if (lines.error) return failed("generic");
  for (const line of lines.data) {
    const { error } = await supabase
      .from("estimate_lines")
      .update({ qty_mode: "manual", manual_qty: line.qty })
      .eq("organization_id", orgId)
      .eq("id", line.id);
    if (error) return failed("generic");
  }
  const { error } = await supabase.from("estimate_areas").delete().eq("organization_id", orgId).eq("id", areaId);
  return error ? failed("generic") : done();
}

async function insertLine(
  context: Editable,
  room: Area | null,
  coverage: number | null,
  line: Omit<Tables["estimate_lines"]["Insert"], "organization_id" | "estimate_id" | "area_id" | "qty_mode"> &
    Pick<Line, "unit" | "qty_mode" | "manual_qty" | "unit_cost_cents" | "markup_bp">,
) {
  const { supabase, orgId, estimate } = context;
  const count = await supabase
    .from("estimate_lines")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("estimate_id", estimate.id);
  const { error } = await supabase.from("estimate_lines").insert({
    ...line,
    ...calculated(line, room, coverage),
    organization_id: orgId,
    estimate_id: estimate.id,
    area_id: room?.id ?? null,
    sort_order: count.count ?? 0,
  });
  return error ? failed("generic") : done();
}

/** `estimateId` says where a line without a room goes. */
export async function addLineFromCatalog(areaId: string | null, catalogItemId: string, estimateId: string): Promise<ActionResult> {
  const context = await editable(estimateId);
  if (!context.ok) return context;
  if (!isUuid(catalogItemId)) return failed("invalidInput");
  const room = areaId === null ? null : await findRoom(context, areaId);
  if (areaId !== null && !room) return failed("notFound");
  const { data: item, error } = await context.supabase
    .from("catalog_items")
    .select("*")
    .eq("organization_id", context.orgId)
    .eq("id", catalogItemId)
    .eq("active", true)
    .maybeSingle();
  if (error) return failed("generic");
  if (!item) return failed("notFound");
  const qtyMode = defaultQtyMode(item.cost_type, item.unit, room !== null, item.coverage_sqft_per_unit);
  return guarded(() =>
    insertLine(context, room, item.coverage_sqft_per_unit, {
      catalog_item_id: item.id,
      cost_type: item.cost_type,
      cost_code_id: item.cost_code_id,
      description: item.name,
      unit: item.unit,
      qty_mode: qtyMode,
      // Without a room to measure, start from one unit and let the user type.
      manual_qty: qtyMode === "manual" ? 1 : null,
      unit_cost_cents: item.unit_cost_cents,
      markup_bp: item.markup_bp,
      taxable: item.taxable,
    }),
  );
}

export async function upsertLine(
  estimateId: string,
  target: { lineId: string } | { areaId: string | null },
  input: LineInput,
): Promise<ActionResult> {
  const parsed = lineSchema.safeParse(input);
  if (!parsed.success) return failed("invalidInput");
  const context = await editable(estimateId);
  if (!context.ok) return context;
  const { supabase, orgId, estimate } = context;
  const v = parsed.data;
  const values = {
    description: v.description,
    cost_type: v.costType,
    unit: v.unit,
    qty_mode: v.qtyMode,
    manual_qty: v.manualQty,
    unit_cost_cents: v.unitCostCents,
    markup_bp: v.markupBp,
    taxable: v.taxable,
  };

  return guarded(async () => {
    if (!("lineId" in target)) {
      const room = target.areaId === null ? null : await findRoom(context, target.areaId);
      if (target.areaId !== null && !room) return failed("notFound");
      return insertLine(context, room, null, values);
    }

    if (!isUuid(target.lineId)) return failed("invalidInput");
    const line = await supabase
      .from("estimate_lines")
      .select("area_id, catalog_item_id")
      .eq("organization_id", orgId)
      .eq("estimate_id", estimate.id)
      .eq("id", target.lineId)
      .maybeSingle();
    if (line.error) return failed("generic");
    if (!line.data) return failed("notFound");
    const room = line.data.area_id ? await findRoom(context, line.data.area_id) : null;
    const coverage = await coverageOf(context, { catalog_item_id: line.data.catalog_item_id, unit: v.unit });
    const { error } = await supabase
      .from("estimate_lines")
      .update({ ...values, ...calculated(values, room, coverage) })
      .eq("organization_id", orgId)
      .eq("id", target.lineId);
    return error ? failed("generic") : done();
  });
}

export async function deleteLine(lineId: string): Promise<ActionResult> {
  const context = await editableOf("estimate_lines", lineId);
  if (!context.ok) return context;
  const { error } = await context.supabase.from("estimate_lines").delete().eq("organization_id", context.orgId).eq("id", lineId);
  return error ? failed("generic") : done();
}

export async function newEstimateVersion(estimateId: string): Promise<ActionResult> {
  const membership = await getMembership();
  const denied = assertCapability(membership, "sales.write");
  if (denied) return denied;
  const { orgId } = membership;
  if (!isUuid(estimateId)) return failed("invalidInput");
  const supabase = await createServerSupabase();
  // duplicate_estimate checks membership itself; this keeps it to the active company.
  const source = await supabase.from("estimates").select("id").eq("organization_id", orgId).eq("id", estimateId).maybeSingle();
  if (source.error) return failed("generic");
  if (!source.data) return failed("notFound");
  const { error } = await supabase.rpc("duplicate_estimate", { p_estimate: estimateId });
  return error ? failed("generic") : done();
}

// Form wrappers ---------------------------------------------------------------

export async function saveArea(estimateId: string, areaId: string | null, _: ActionResult | null, form: FormData) {
  const parsed = parseAreaForm(form);
  return parsed.ok ? upsertArea(estimateId, areaId, parsed.input) : failed(parsed.error);
}

export async function saveLine(
  estimateId: string,
  target: { lineId: string } | { areaId: string | null },
  _: ActionResult | null,
  form: FormData,
) {
  const parsed = parseLineForm(form);
  return parsed.ok ? upsertLine(estimateId, target, parsed.input) : failed(parsed.error);
}

export async function startVersion(jobId: string, estimateId: string): Promise<ActionResult> {
  const result = await newEstimateVersion(estimateId);
  // Leaves the old version's address, so the new one is shown.
  if (result.ok) redirect(`/jobs/${jobId}/estimate`);
  return result;
}
