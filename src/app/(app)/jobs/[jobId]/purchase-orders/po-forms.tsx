"use client";

import { useId } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Field } from "@/components/form-fields";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { formatQty, formatUSD } from "@/lib/format";
import type { AppLocale } from "@/lib/locale";
import type { Database } from "@/lib/supabase/database.types";
import { COST_TYPES, UNITS } from "@/lib/validation/catalog";
import { PO_KINDS } from "@/lib/validation/purchase-order";
import { addBudgetSelection, deletePoLine, newPurchaseOrder, savePoLine, savePurchaseOrder, sendPurchaseOrder, voidPurchaseOrder } from "./actions";

type Order = { id: string; contact_id: string; kind: (typeof PO_KINDS)[number]; scope: string | null };
export type Vendor = { id: string; name: string; type: string };
export type PoLineRow = Pick<
  Database["public"]["Tables"]["purchase_order_lines"]["Row"],
  "id" | "cost_type" | "description" | "unit" | "qty" | "unit_cost_cents" | "amount_cents"
>;
export type BudgetChoice = { id: string; description: string; qty: number; unit: PoLineRow["unit"]; costCents: number };

const ERRORS = "purchasing.errors";

/** Creates an order, or edits vendor, type and scope of a draft. */
export function PoForm({ jobId, order, vendors }: { jobId: string; order?: Order; vendors: Vendor[] }) {
  const t = useTranslations("purchasing");
  const types = useTranslations("contacts.types");
  const uid = useId();
  return (
    <SettingsForm
      action={order ? savePurchaseOrder.bind(null, order.id) : newPurchaseOrder.bind(null, jobId)}
      errors={ERRORS}
      success={order ? t("saved") : undefined}
      className="flex flex-col gap-3"
    >
      {(pending) => (
        <div role="form" aria-label={t(order ? "details" : "new")} className="flex flex-col gap-3">
          <Field id={`${uid}contact`} label={t("vendor")}>
            <NativeSelect id={`${uid}contact`} name="contactId" defaultValue={order?.contact_id ?? ""} required>
              <option value="">{t("chooseVendor")}</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({types(v.type as "sub" | "vendor")})
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id={`${uid}kind`} label={t("kind")}>
            <NativeSelect id={`${uid}kind`} name="kind" defaultValue={order?.kind ?? "purchase_order"}>
              {PO_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(`kinds.${kind}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id={`${uid}scope`} label={t("scope")}>
            <Textarea id={`${uid}scope`} name="scope" defaultValue={order?.scope ?? ""} maxLength={5000} />
          </Field>
          <Button type="submit" disabled={pending} className="h-10 self-start">
            {t(order ? "save" : "create")}
          </Button>
        </div>
      )}
    </SettingsForm>
  );
}

function LineForm({ poId, line }: { poId: string; line?: PoLineRow }) {
  const t = useTranslations("purchasing");
  const c = useTranslations("catalog");
  const uid = useId();
  return (
    <SettingsForm action={savePoLine.bind(null, poId, line?.id ?? null)} errors={ERRORS} success={line ? t("saved") : undefined} className="flex flex-col gap-3">
      {(pending) => (
        <div role="form" aria-label={t(line ? "editLine" : "addLine")} className="flex flex-col gap-3">
          <Field id={`${uid}description`} label={t("description")}>
            <Input id={`${uid}description`} name="description" defaultValue={line?.description} maxLength={1000} required />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field id={`${uid}costType`} label={t("costType")}>
              <NativeSelect id={`${uid}costType`} name="costType" defaultValue={line?.cost_type ?? "subcontractor"}>
                {COST_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {c(`costTypes.${value}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id={`${uid}unit`} label={t("unit")}>
              <NativeSelect id={`${uid}unit`} name="unit" defaultValue={line?.unit ?? "each"}>
                {UNITS.map((value) => (
                  <option key={value} value={value}>
                    {c(`units.${value}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id={`${uid}qty`} label={t("qty")}>
              <Input id={`${uid}qty`} name="qty" inputMode="decimal" defaultValue={line ? String(line.qty) : "1"} required />
            </Field>
            <Field id={`${uid}unitCost`} label={t("unitCost")}>
              <Input id={`${uid}unitCost`} name="unitCost" inputMode="decimal" defaultValue={line ? (line.unit_cost_cents / 100).toFixed(2) : ""} required />
            </Field>
          </div>
          <Button type="submit" disabled={pending} className="self-start">
            {t(line ? "saveLine" : "addLine")}
          </Button>
        </div>
      )}
    </SettingsForm>
  );
}

/** The lines of an order, cost only. */
export function PoLines({ poId, lines, readOnly }: { poId: string; lines: PoLineRow[]; readOnly: boolean }) {
  const t = useTranslations("purchasing");
  const locale = useLocale() as AppLocale;
  return (
    <section className="flex flex-col gap-3 rounded-lg border p-3">
      {lines.length === 0 && <p className="text-sm text-muted-foreground">{t("noItems")}</p>}
      <ul data-testid="po-lines" className="divide-y">
        {lines.map((line) => (
          <li key={line.id} aria-label={line.description} className="flex flex-col gap-1 py-3">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 break-words">{line.description}</span>
              <span className="font-medium tabular-nums">{formatUSD(line.amount_cents, locale)}</span>
            </div>
            <span className="text-sm text-muted-foreground tabular-nums">
              {t("lineMath", { qty: formatQty(line.qty, line.unit, locale), unitCost: formatUSD(line.unit_cost_cents, locale) })}
            </span>
            {!readOnly && (
              <details>
                <summary className="w-fit cursor-pointer py-1 text-sm underline">{t("editLine")}</summary>
                <div className="flex flex-col gap-3 pt-2">
                  <LineForm poId={poId} line={line} />
                  <SettingsForm action={() => deletePoLine(poId, line.id)} errors={ERRORS} className="flex flex-col items-start gap-2">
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
        ))}
      </ul>
      {!readOnly && (
        <details>
          <summary className="w-fit cursor-pointer py-1 text-sm underline">{t("addLine")}</summary>
          <div className="pt-2">
            {/* A new form after each line, so the fields start empty again. */}
            <LineForm key={lines.length} poId={poId} />
          </div>
        </details>
      )}
    </section>
  );
}

export function BudgetPicker({ poId, choices }: { poId: string; choices: BudgetChoice[] }) {
  const t = useTranslations("purchasing");
  const locale = useLocale() as AppLocale;
  return (
    <section className="rounded-lg border p-3">
      <SettingsForm key={choices.length} action={addBudgetSelection.bind(null, poId)} errors={ERRORS} className="flex flex-col gap-2">
        {(pending) => (
          <div role="form" aria-label={t("fromBudget")} className="flex flex-col gap-2">
            <h2 className="font-medium">{t("fromBudget")}</h2>
            <ul className="divide-y">
              {choices.map((line) => (
                <li key={line.id}>
                  <label className="flex items-start gap-3 py-2">
                    <input type="checkbox" name="budgetLineId" value={line.id} className="mt-1 size-5 shrink-0" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="break-words">{line.description}</span>
                      <span className="text-sm text-muted-foreground">{formatQty(line.qty, line.unit, locale)}</span>
                    </span>
                    <span className="tabular-nums">{formatUSD(line.costCents, locale)}</span>
                  </label>
                </li>
              ))}
            </ul>
            <Button type="submit" variant="outline" disabled={pending} className="h-10 self-start">
              {t("addSelected")}
            </Button>
          </div>
        )}
      </SettingsForm>
    </section>
  );
}

export function SendPoForm({ id }: { id: string }) {
  const t = useTranslations("purchasing");
  return (
    <SettingsForm action={() => sendPurchaseOrder(id)} errors={ERRORS} className="flex flex-col items-start gap-1">
      {(pending) => (
        <>
          <Button type="submit" disabled={pending} className="h-10">
            {t("send")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("sendHelp")}</p>
        </>
      )}
    </SettingsForm>
  );
}

export function VoidPoForm({ id }: { id: string }) {
  const t = useTranslations("purchasing");
  return (
    <SettingsForm action={() => voidPurchaseOrder(id)} errors={ERRORS} className="flex flex-col items-start gap-1">
      {(pending) => (
        <>
          <Button type="submit" variant="destructive" size="sm" disabled={pending}>
            {t("void")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("voidHelp")}</p>
        </>
      )}
    </SettingsForm>
  );
}
