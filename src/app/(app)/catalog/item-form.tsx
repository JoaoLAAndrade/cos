"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Field } from "@/components/form-fields";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { bpToPercent } from "@/lib/settings/org";
import type { Database } from "@/lib/supabase/database.types";
import { COST_TYPES, UNITS } from "@/lib/validation/catalog";
import { addItem, saveItem, toggleItem } from "./actions";

type Item = Database["public"]["Tables"]["catalog_items"]["Row"];
export type CostCode = { id: string; code: string; name: string };

/** Name, unit, cost and markup are always in sight; the rest sits under "more options". */
export function ItemForm({ item, costCodes }: { item?: Item; costCodes: CostCode[] }) {
  const t = useTranslations("catalog");
  const uid = useId();
  const id = (name: string) => `${uid}${name}`;
  const [costType, setCostType] = useState(item?.cost_type ?? "material");

  const details = (
    <>
      <Field id={id("costType")} label={t("costType")}>
        <NativeSelect
          id={id("costType")}
          name="costType"
          value={costType}
          onChange={(event) => setCostType(event.target.value as Item["cost_type"])}
        >
          {COST_TYPES.map((value) => (
            <option key={value} value={value}>
              {t(`costTypes.${value}`)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <label className="flex items-center gap-2 text-sm">
        {/* A new item follows its type: only material is taxable by default. */}
        <input
          key={item ? "saved" : costType}
          type="checkbox"
          name="taxable"
          defaultChecked={item ? item.taxable : costType === "material"}
          className="size-4"
        />
        {t("taxable")}
      </label>
      <Field id={id("costCode")} label={t("costCode")}>
        <NativeSelect id={id("costCode")} name="costCodeId" defaultValue={item?.cost_code_id ?? ""}>
          <option value="">{t("noCostCode")}</option>
          {costCodes.map((code) => (
            <option key={code.id} value={code.id}>
              {code.code} · {code.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id={id("coverage")} label={t("coverage")}>
        <Input id={id("coverage")} name="coverage" inputMode="decimal" defaultValue={item?.coverage_sqft_per_unit ?? ""} />
      </Field>
      <Field id={id("description")} label={t("description")}>
        <Textarea id={id("description")} name="description" rows={2} defaultValue={item?.description ?? ""} />
      </Field>
    </>
  );

  return (
    <SettingsForm
      action={item ? saveItem.bind(null, item.id) : addItem}
      errors="catalog.errors"
      success={t("saved")}
      className="flex flex-col gap-3"
    >
      {(pending) => (
        <>
          <Field id={id("name")} label={t("name")}>
            <Input id={id("name")} name="name" defaultValue={item?.name} required />
          </Field>
          <div className="grid grid-cols-3 items-end gap-2">
            <Field id={id("unit")} label={t("unit")}>
              <NativeSelect id={id("unit")} name="unit" defaultValue={item?.unit ?? "sqft"}>
                {UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {t(`units.${unit}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id={id("unitCost")} label={t("unitCost")}>
              <Input
                id={id("unitCost")}
                name="unitCost"
                inputMode="decimal"
                defaultValue={item ? (item.unit_cost_cents / 100).toFixed(2) : ""}
                required
              />
            </Field>
            <Field id={id("markup")} label={t("markup")}>
              <Input
                id={id("markup")}
                name="markupPercent"
                inputMode="decimal"
                defaultValue={item ? bpToPercent(item.markup_bp) : "0"}
                required
              />
            </Field>
          </div>
          {item ? (
            <details>
              <summary className="cursor-pointer text-sm underline">{t("more")}</summary>
              <div className="flex flex-col gap-3 pt-3">{details}</div>
            </details>
          ) : (
            details
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {t(item ? "save" : "create")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}

export function ActiveToggle({ itemId, active }: { itemId: string; active: boolean }) {
  const t = useTranslations("catalog");
  return (
    <SettingsForm action={() => toggleItem(itemId, !active)} errors="catalog.errors" className="flex flex-col items-start gap-2">
      {(pending) => (
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {t(active ? "deactivate" : "reactivate")}
        </Button>
      )}
    </SettingsForm>
  );
}
