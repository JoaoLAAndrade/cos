"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { RoomSize } from "@/lib/estimating/line";
import { formatUSD } from "@/lib/format";
import type { AppLocale } from "@/lib/locale";
import type { Database } from "@/lib/supabase/database.types";
import { addLineFromCatalog } from "./actions";
import { LineForm } from "./line-row";

export type CatalogChoice = Pick<
  Database["public"]["Tables"]["catalog_items"]["Row"],
  "id" | "name" | "cost_type" | "unit" | "unit_cost_cents" | "coverage_sqft_per_unit" | "active"
>;

type Props = {
  estimateId: string;
  areaId: string | null;
  roomName: string;
  room: RoomSize | null;
  catalog: CatalogChoice[];
};

/** Stays open after each addition, so a whole room can be filled in one go. */
export function AddLineDialog({ estimateId, areaId, roomName, room, catalog }: Props) {
  const t = useTranslations("estimates");
  const c = useTranslations("catalog");
  const locale = useLocale() as AppLocale;
  const [search, setSearch] = useState("");
  const [added, setAdded] = useState("");
  const [error, setError] = useState("");
  // A new key empties the free line form after it is saved.
  const [freeKey, setFreeKey] = useState(0);
  const [pending, startTransition] = useTransition();

  const choices = catalog.filter((item) => item.active && item.name.toLowerCase().includes(search.trim().toLowerCase()));

  function pick(item: CatalogChoice) {
    setAdded("");
    setError("");
    startTransition(async () => {
      const result = await addLineFromCatalog(areaId, item.id, estimateId);
      if (result.ok) setAdded(item.name);
      else setError(result.error);
    });
  }

  return (
    <Dialog
      onOpenChange={() => {
        setSearch("");
        setAdded("");
        setError("");
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" className="h-10 w-full">
          {t("addItem")}
        </Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="flex max-h-[85dvh] flex-col sm:max-w-md">
        <DialogTitle>{t("addItemTo", { room: roomName })}</DialogTitle>
        <DialogDescription className="sr-only">{t("fromCatalog")}</DialogDescription>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-1">
          <details>
            <summary className="cursor-pointer rounded-lg border p-3 font-medium">{t("customLine")}</summary>
            <div className="pt-3">
              <LineForm
                key={freeKey}
                estimateId={estimateId}
                target={{ areaId }}
                room={room}
                coverage={null}
                onSaved={(description) => {
                  setError("");
                  setAdded(description);
                  setFreeKey((key) => key + 1);
                }}
              />
            </div>
          </details>
          <h3 className="font-medium">{t("fromCatalog")}</h3>
          <Input type="search" aria-label={t("searchCatalog")} placeholder={t("searchCatalog")} value={search} onChange={(event) => setSearch(event.target.value)} />
          {choices.length === 0 && <p className="text-muted-foreground">{t("catalogEmpty")}</p>}
          <ul className="flex flex-col gap-2">
            {choices.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-label={item.name}
                  disabled={pending}
                  onClick={() => pick(item)}
                  className="flex w-full flex-col items-start gap-1 rounded-lg border p-3 text-left hover:bg-muted disabled:opacity-50"
                >
                  <span className="break-words">{item.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {c(`costTypes.${item.cost_type}`)} · {formatUSD(item.unit_cost_cents, locale)} / {c(`units.${item.unit}`)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        {added && (
          <p role="status" className="text-sm">
            {t("added", { name: added })}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {t(`errors.${error}`)}
          </p>
        )}
        <DialogClose asChild>
          <Button type="button" variant="outline" className="h-10">
            {t("done")}
          </Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
