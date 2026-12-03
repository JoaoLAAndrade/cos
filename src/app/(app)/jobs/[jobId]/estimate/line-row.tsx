"use client";

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Field } from "@/components/form-fields";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { ActionResult } from "@/lib/action-result";
import { computeLine, followsRoom, type LineUnit, type RoomSize } from "@/lib/estimating/line";
import { formatQty, formatUSD } from "@/lib/format";
import type { AppLocale } from "@/lib/locale";
import { bpToPercent } from "@/lib/settings/org";
import type { Database } from "@/lib/supabase/database.types";
import { COST_TYPES, UNITS } from "@/lib/validation/catalog";
import { parseLineForm, QTY_MODES } from "@/lib/validation/estimate";

/** The columns an estimate line and a change order line have in common. */
export type Line = Pick<
  Database["public"]["Tables"]["estimate_lines"]["Row"],
  | "id" | "catalog_item_id" | "cost_type" | "description" | "unit" | "qty_mode" | "manual_qty" | "qty"
  | "unit_cost_cents" | "markup_bp" | "unit_price_cents" | "cost_cents" | "price_cents" | "taxable"
>;

export type SaveLine = (state: ActionResult | null, form: FormData) => Promise<ActionResult>;

type FieldsProps = {
  save: SaveLine;
  room: RoomSize | null;
  coverage: number | null;
  line?: Line;
  onSaved?: (description: string) => void;
};

/** The form of one line, with a preview of what the server will calculate. */
export function LineForm({ save, room, coverage, line, onSaved }: FieldsProps) {
  const t = useTranslations("estimates");
  const c = useTranslations("catalog");
  const locale = useLocale() as AppLocale;
  const uid = useId();
  const id = (name: string) => `${uid}${name}`;
  const [values, setValues] = useState(() => ({
    description: line?.description ?? "",
    costType: line?.cost_type ?? "other",
    unit: (line?.unit ?? "each") as LineUnit,
    qtyMode: line?.qty_mode ?? "manual",
    manualQty: line ? String(line.manual_qty ?? line.qty) : "1",
    unitCost: line ? (line.unit_cost_cents / 100).toFixed(2) : "",
    markupPercent: line ? bpToPercent(line.markup_bp) : "0",
    taxable: line?.taxable ?? false,
  }));
  const set = (name: keyof typeof values) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [name]: event.target.value }));

  const canFollow = followsRoom(values.unit, room !== null, coverage);
  const qtyMode = canFollow ? values.qtyMode : "manual";

  function preview() {
    const form = new FormData();
    for (const [name, value] of Object.entries({ ...values, qtyMode })) {
      if (name !== "taxable") form.set(name, String(value));
    }
    form.set("description", values.description || "-");
    const parsed = parseLineForm(form);
    if (!parsed.ok) return null;
    try {
      return computeLine(parsed.input, room, coverage);
    } catch {
      return null;
    }
  }
  const result = preview();

  return (
    <SettingsForm
      action={async (state, form) => {
        const saved = await save(state, form);
        if (saved.ok) onSaved?.(values.description.trim());
        return saved;
      }}
      errors="estimates.errors"
      success={line ? t("saved") : undefined}
      className="flex flex-col gap-3"
    >
      {(pending) => (
        <>
          <Field id={id("description")} label={t("description")}>
            <Input id={id("description")} name="description" value={values.description} onChange={set("description")} required />
          </Field>
          {line ? (
            <>
              <input type="hidden" name="costType" value={values.costType} />
              <input type="hidden" name="unit" value={values.unit} />
            </>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Field id={id("costType")} label={t("costType")}>
                <NativeSelect id={id("costType")} name="costType" value={values.costType} onChange={set("costType")}>
                  {COST_TYPES.map((value) => (
                    <option key={value} value={value}>
                      {c(`costTypes.${value}`)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id={id("unit")} label={t("unit")}>
                <NativeSelect id={id("unit")} name="unit" value={values.unit} onChange={set("unit")}>
                  {UNITS.map((value) => (
                    <option key={value} value={value}>
                      {c(`units.${value}`)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
          )}
          {canFollow ? (
            <Field id={id("qtyMode")} label={t("qtyMode")}>
              <NativeSelect id={id("qtyMode")} name="qtyMode" value={qtyMode} onChange={set("qtyMode")}>
                {QTY_MODES.map((value) => (
                  <option key={value} value={value}>
                    {t(`qtyModes.${value}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : (
            <input type="hidden" name="qtyMode" value="manual" />
          )}
          {qtyMode === "manual" && (
            <Field id={id("manualQty")} label={t("manualQty", { unit: c(`units.${values.unit}`) })}>
              <Input id={id("manualQty")} name="manualQty" inputMode="decimal" value={values.manualQty} onChange={set("manualQty")} />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Field id={id("unitCost")} label={t("unitCost")}>
              <Input id={id("unitCost")} name="unitCost" inputMode="decimal" value={values.unitCost} onChange={set("unitCost")} required />
            </Field>
            <Field id={id("markup")} label={t("markup")}>
              <Input id={id("markup")} name="markupPercent" inputMode="decimal" value={values.markupPercent} onChange={set("markupPercent")} required />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="taxable"
              checked={values.taxable}
              onChange={(event) => setValues((current) => ({ ...current, taxable: event.target.checked }))}
              className="size-4"
            />
            {t("taxable")}
          </label>
          {result && (
            <p data-testid="line-preview" className="text-sm text-muted-foreground">
              {t("preview", {
                qty: formatQty(result.qty, values.unit, locale),
                cost: formatUSD(result.costCents, locale),
                price: formatUSD(result.priceCents, locale),
              })}
            </p>
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {t(line ? "saveLine" : "addLine")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}

/** One priced line: the numbers in sight, the form under "edit". */
export function LineRow({ line, room, coverage, readOnly, save, remove }: {
  line: Line;
  room: RoomSize | null;
  coverage: number | null;
  readOnly: boolean;
  save: SaveLine;
  remove: () => Promise<ActionResult>;
}) {
  const t = useTranslations("estimates");
  const locale = useLocale() as AppLocale;

  return (
    <li aria-label={line.description} className="flex flex-col gap-1 py-3">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 break-words">{line.description}</span>
        <span className="font-medium tabular-nums">{formatUSD(line.price_cents, locale)}</span>
      </div>
      <div className="flex flex-wrap justify-between gap-x-3 text-sm text-muted-foreground tabular-nums">
        <span data-testid="line-math">
          {t("lineMath", { qty: formatQty(line.qty, line.unit, locale), unitPrice: formatUSD(line.unit_price_cents, locale) })}
        </span>
        <span>{t("lineCost", { cost: formatUSD(line.cost_cents, locale) })}</span>
      </div>
      {!readOnly && (
        <details>
          <summary className="w-fit cursor-pointer py-1 text-sm underline">{t("editLine")}</summary>
          <div className="flex flex-col gap-3 pt-2">
            <LineForm save={save} room={room} coverage={coverage} line={line} />
            <SettingsForm action={remove} errors="estimates.errors" className="flex flex-col items-start gap-2">
              {(pending) => (
                <Button type="submit" variant="destructive" size="sm" disabled={pending}>
                  {t("deleteLine")}
                </Button>
              )}
            </SettingsForm>
          </div>
        </details>
      )}
    </li>
  );
}
