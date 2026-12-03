import type { Cents } from "../money";
import { areaSqft, lineQuantity, priceLine, type QtyMode } from "./calc";

// Used by the server to save a line and by the browser to preview it.

export type LineUnit = "sqft" | "lf" | "each" | "box" | "hour";

export type RoomSize = { lengthFt: number | null; widthFt: number | null; sqft: number | null; wasteBp: number };

/** A coverage converts sq ft into other units; a line sold by sq ft needs none. */
const coverageFor = (unit: LineUnit, coverage: number | null) => (unit === "sqft" ? null : coverage);

/** Whether the quantity of a line can come from the size of its room. */
export const followsRoom = (unit: LineUnit, hasRoom: boolean, coverage: number | null) =>
  hasRoom && (unit === "sqft" || coverageFor(unit, coverage) !== null);

/** Waste is added by default to material only (D14); every line can still be changed. */
export function defaultQtyMode(costType: string, unit: LineUnit, hasRoom: boolean, coverage: number | null): QtyMode {
  if (!followsRoom(unit, hasRoom, coverage)) return "manual";
  return costType === "material" ? "area_with_waste" : "area";
}

export function computeLine(
  line: { unit: LineUnit; qtyMode: QtyMode; manualQty: number | null; unitCostCents: Cents; markupBp: number },
  room: RoomSize | null,
  coverage: number | null,
) {
  const qtyMode: QtyMode = followsRoom(line.unit, room !== null, coverage) ? line.qtyMode : "manual";
  const manualQty = qtyMode === "manual" ? (line.manualQty ?? 0) : null;
  const qty = lineQuantity({
    qtyMode,
    manualQty,
    areaSqft: room ? areaSqft(room) : 0,
    wasteBp: room?.wasteBp ?? 0,
    coverageSqftPerUnit: coverageFor(line.unit, coverage),
  });
  return { qtyMode, manualQty, qty, ...priceLine({ qty, unitCostCents: line.unitCostCents, markupBp: line.markupBp }) };
}

export type CostGroup = "material" | "labor" | "other";
export const COST_GROUPS: readonly CostGroup[] = ["material", "labor", "other"];

export const costGroup = (costType: string): CostGroup =>
  costType === "material" || costType === "labor" ? costType : "other";

/** Cost and price of material, labor and everything else. */
export function costGroups(lines: { cost_type: string; cost_cents: Cents; price_cents: Cents }[]) {
  const sums = {
    material: { costCents: 0, priceCents: 0 },
    labor: { costCents: 0, priceCents: 0 },
    other: { costCents: 0, priceCents: 0 },
  };
  for (const line of lines) {
    const sum = sums[costGroup(line.cost_type)];
    sum.costCents += line.cost_cents;
    sum.priceCents += line.price_cents;
  }
  return sums;
}
