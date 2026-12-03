import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { createServerSupabase } from "@/lib/supabase/server";
import { ITEM_FILTERS } from "@/lib/validation/catalog";
import { likePattern } from "@/lib/validation/crm";
import { CostList } from "./cost-list";
import { ActiveToggle, ItemForm } from "./item-form";

/** Start of the names of the seeded examples, whose prices are made up. */
const EXAMPLE_PREFIX = "EDIT ·";

export default async function CatalogPage({ searchParams }: PageProps<"/catalog">) {
  const { orgId, role } = await requireCapability("catalog.readCost");
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const show = ITEM_FILTERS.find((value) => value === params.show) ?? "active";
  const created = typeof params.created === "string" ? params.created : "";
  const t = await getTranslations("catalog");

  const supabase = await createServerSupabase();
  if (!can(role, "catalog.write")) return <CostList supabase={supabase} />;
  let query = supabase.from("catalog_items").select("*").eq("organization_id", orgId).order("name").order("id");
  if (show !== "all") query = query.eq("active", show === "active");
  if (q) query = query.ilike("name", likePattern(q));
  const [items, costCodes] = await Promise.all([
    query,
    supabase.from("cost_codes").select("id, code, name").eq("organization_id", orgId).order("code"),
  ]);
  if (items.error) throw new Error(`catalog unavailable: ${items.error.message}`);
  if (costCodes.error) throw new Error(`cost codes unavailable: ${costCodes.error.message}`);

  return (
    <main className="flex w-full max-w-2xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {created && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("created")}
        </p>
      )}
      <details key={created} className="rounded-lg border p-3">
        <summary className="cursor-pointer font-medium">{t("new")}</summary>
        <div data-testid="new-item" className="pt-4">
          <ItemForm costCodes={costCodes.data} />
        </div>
      </details>
      <form className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-40 flex-1 flex-col gap-2">
          <Label htmlFor="q">{t("search")}</Label>
          <Input id="q" name="q" type="search" defaultValue={q} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="show">{t("show")}</Label>
          <NativeSelect id="show" name="show" defaultValue={show}>
            {ITEM_FILTERS.map((value) => (
              <option key={value} value={value}>
                {t(`filters.${value}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button type="submit" variant="outline">
          {t("filter")}
        </Button>
      </form>
      {items.data.some((item) => item.name.startsWith(EXAMPLE_PREFIX)) && (
        <p className="text-sm text-muted-foreground">{t("exampleHelp")}</p>
      )}
      {items.data.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul data-testid="catalog-list" className="flex flex-col gap-3">
          {items.data.map((item) => (
            <li key={item.id} aria-label={item.name} className="flex flex-col gap-3 rounded-lg border p-3">
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary">{t(`costTypes.${item.cost_type}`)}</Badge>
                {!item.active && <Badge variant="outline">{t("inactive")}</Badge>}
                {item.name.startsWith(EXAMPLE_PREFIX) && <Badge variant="destructive">{t("example")}</Badge>}
              </div>
              <ItemForm item={item} costCodes={costCodes.data} />
              <ActiveToggle itemId={item.id} active={item.active} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
