"use client";

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Field } from "@/components/form-fields";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { areaSqft, lineQuantity } from "@/lib/estimating/calc";
import { COST_GROUPS, costGroup, costGroups, type RoomSize } from "@/lib/estimating/line";
import { formatUSD } from "@/lib/format";
import type { AppLocale } from "@/lib/locale";
import { bpToPercent } from "@/lib/settings/org";
import type { Database } from "@/lib/supabase/database.types";
import { parseAreaForm } from "@/lib/validation/estimate";
import { addLineFromCatalog, deleteArea, deleteLine, saveArea, saveLine } from "./actions";
import { AddLineDialog, type CatalogChoice } from "./add-line-dialog";
import { type Line, LineRow } from "./line-row";

export type Area = Database["public"]["Tables"]["estimate_areas"]["Row"];

const roomSize = (area: Area): RoomSize => ({
  lengthFt: area.length_ft,
  widthFt: area.width_ft,
  sqft: area.sqft,
  wasteBp: area.waste_bp,
});

function useSizeText() {
  const t = useTranslations("estimates");
  const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
  return (room: RoomSize) => {
    const area = areaSqft(room);
    const total = lineQuantity({ qtyMode: "area_with_waste", manualQty: null, areaSqft: area, wasteBp: room.wasteBp, coverageSqftPerUnit: null });
    return t("areaPreview", { area: number.format(area), waste: bpToPercent(room.wasteBp), total: number.format(total) });
  };
}

export function AreaForm({ estimateId, area }: { estimateId: string; area?: Area }) {
  const t = useTranslations("estimates");
  const sizeText = useSizeText();
  const uid = useId();
  const [values, setValues] = useState(() => ({
    name: area?.name ?? "",
    lengthFt: String(area?.length_ft ?? ""),
    widthFt: String(area?.width_ft ?? ""),
    sqft: String(area?.sqft ?? ""),
    wastePercent: bpToPercent(area?.waste_bp ?? 1000),
  }));

  function preview() {
    const form = new FormData();
    for (const [name, value] of Object.entries(values)) form.set(name, value);
    form.set("name", "-");
    const parsed = parseAreaForm(form);
    return parsed.ok ? sizeText(parsed.input) : null;
  }
  const text = preview();

  const field = (name: keyof typeof values, label: string, decimal = true) => (
    <Field id={uid + name} label={label}>
      <Input
        id={uid + name}
        name={name}
        inputMode={decimal ? "decimal" : undefined}
        required={name === "name"}
        value={values[name]}
        onChange={(event) => setValues((current) => ({ ...current, [name]: event.target.value }))}
      />
    </Field>
  );

  return (
    <SettingsForm
      action={saveArea.bind(null, estimateId, area?.id ?? null)}
      errors="estimates.errors"
      success={area ? t("saved") : undefined}
      className="flex flex-col gap-3"
    >
      {(pending) => (
        <>
          {field("name", t("roomName"), false)}
          <div className="grid grid-cols-2 gap-2">
            {field("lengthFt", t("lengthFt"))}
            {field("widthFt", t("widthFt"))}
          </div>
          <div className="grid grid-cols-2 items-end gap-2">
            {field("sqft", t("sqft"))}
            {field("wastePercent", t("wastePercent"))}
          </div>
          {text && (
            <p data-testid="area-preview" className="text-sm text-muted-foreground">
              {text}
            </p>
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {t(area ? "saveRoom" : "addRoom")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}

type CardProps = {
  estimateId: string;
  /** null: the items that belong to no room. */
  area: Area | null;
  lines: Line[];
  catalog: CatalogChoice[];
  readOnly: boolean;
};

/** One room: its size, then material, labor and the rest, each with its own sum. */
export function AreaCard({ estimateId, area, lines, catalog, readOnly }: CardProps) {
  const t = useTranslations("estimates");
  const locale = useLocale() as AppLocale;
  const sizeText = useSizeText();
  const titleId = useId();
  const name = area?.name ?? t("noRoom");
  const room = area && roomSize(area);
  const sums = costGroups(lines);

  const coverage = (line: Line) => {
    const item = catalog.find(({ id }) => id === line.catalog_item_id);
    return item && item.unit === line.unit ? item.coverage_sqft_per_unit : null;
  };

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3 rounded-lg border p-3">
      <header className="flex flex-col gap-1">
        <h2 id={titleId} className="text-lg font-semibold break-words">
          {name}
        </h2>
        {room && <p className="text-sm text-muted-foreground">{sizeText(room)}</p>}
      </header>
      {lines.length === 0 && <p className="text-sm text-muted-foreground">{t("noItems")}</p>}
      {COST_GROUPS.map((group) => {
        const own = lines.filter((line) => costGroup(line.cost_type) === group);
        if (own.length === 0) return null;
        return (
          <div key={group} data-testid={`group-${group}`}>
            <h3 className="flex justify-between gap-3 rounded-md bg-muted px-2 py-1 text-sm font-medium">
              <span>{t(`groups.${group}`)}</span>
              <span className="tabular-nums">{formatUSD(sums[group].priceCents, locale)}</span>
            </h3>
            <ul className="divide-y">
              {own.map((line) => (
                <LineRow
                  key={line.id}
                  line={line}
                  room={room}
                  coverage={coverage(line)}
                  readOnly={readOnly}
                  save={saveLine.bind(null, estimateId, { lineId: line.id })}
                  remove={() => deleteLine(line.id)}
                />
              ))}
            </ul>
          </div>
        );
      })}
      {!readOnly && (
        <>
          <AddLineDialog
            save={saveLine.bind(null, estimateId, { areaId: area?.id ?? null })}
            addFromCatalog={(itemId) => addLineFromCatalog(area?.id ?? null, itemId, estimateId)}
            roomName={name}
            room={room}
            catalog={catalog}
          />
          {area && (
            <details>
              <summary className="w-fit cursor-pointer py-1 text-sm underline">{t("editRoom")}</summary>
              <div className="flex flex-col gap-3 pt-2">
                <AreaForm estimateId={estimateId} area={area} />
                <details>
                  <summary className="w-fit cursor-pointer py-1 text-sm text-destructive underline">{t("deleteRoom")}</summary>
                  <SettingsForm action={() => deleteArea(area.id)} errors="estimates.errors" className="flex flex-col items-start gap-2 pt-2">
                    {(pending) => (
                      <>
                        <p className="text-sm">{t("deleteRoomHelp")}</p>
                        <Button type="submit" variant="destructive" size="sm" disabled={pending}>
                          {t("confirmDeleteRoom")}
                        </Button>
                      </>
                    )}
                  </SettingsForm>
                </details>
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
