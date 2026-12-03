import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import type { createServerSupabase } from "@/lib/supabase/server";

/** The catalog for who may not change it: names and unit cost, from the cost function. */
export async function CostList({ supabase }: { supabase: Awaited<ReturnType<typeof createServerSupabase>> }) {
  const t = await getTranslations("catalog");
  const locale = parseLocale(await getLocale());
  const { data, error } = await supabase.rpc("catalog_cost_items");
  if (error) throw new Error(`catalog unavailable: ${error.message}`);
  const items = data.filter((item) => item.active).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <main className="flex w-full max-w-2xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {items.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul data-testid="catalog-list" className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.id} aria-label={item.name} className="flex flex-col gap-1 rounded-lg border p-3">
              <Badge variant="secondary" className="w-fit">
                {t(`costTypes.${item.cost_type}`)}
              </Badge>
              <span className="font-medium break-words">{item.name}</span>
              <span className="text-sm text-muted-foreground tabular-nums">
                {formatUSD(item.unit_cost_cents, locale)} / {t(`units.${item.unit}`)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
