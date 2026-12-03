import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { createServerSupabase } from "@/lib/supabase/server";
import { getJob } from "../get-job";
import { AreaCard, AreaForm } from "./area-card";
import { TotalsPanel } from "./totals-panel";
import { CreateEstimateForm, NewVersionForm } from "./version-forms";

export default async function EstimatePage({ params, searchParams }: PageProps<"/jobs/[jobId]/estimate">) {
  const job = await getJob((await params).jobId);
  const { orgId, role } = await requireCapability("sales.read");
  const writes = can(role, "sales.write");
  const wanted = (await searchParams).v;
  const t = await getTranslations("estimates");
  const supabase = await createServerSupabase();

  const versions = await supabase
    .from("estimates")
    .select("id, number, version, status")
    .eq("organization_id", orgId)
    .eq("job_id", job.id)
    .order("version", { ascending: false })
    .order("created_at", { ascending: false });
  if (versions.error) throw new Error(`estimates unavailable: ${versions.error.message}`);

  const latest = versions.data[0];
  if (!latest) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-muted-foreground">{t("none")}</p>
        {writes && <CreateEstimateForm jobId={job.id} />}
      </div>
    );
  }

  const estimate = versions.data.find(({ id }) => id === wanted) ?? latest;
  const old = estimate.id !== latest.id;
  const locked = old || estimate.status !== "draft";
  const readOnly = !writes || locked;

  const [areas, lines, catalog, org] = await Promise.all([
    supabase.from("estimate_areas").select("*").eq("organization_id", orgId).eq("estimate_id", estimate.id).order("sort_order").order("created_at"),
    supabase.from("estimate_lines").select("*").eq("organization_id", orgId).eq("estimate_id", estimate.id).order("sort_order").order("created_at"),
    // Inactive items too: old lines still need their coverage. The picker hides them.
    supabase.from("catalog_items").select("id, name, cost_type, unit, unit_cost_cents, coverage_sqft_per_unit, active").eq("organization_id", orgId).order("name"),
    supabase.from("organizations").select("sales_tax_enabled, sales_tax_bp").eq("id", orgId).single(),
  ]);
  if (areas.error) throw new Error(`rooms unavailable: ${areas.error.message}`);
  if (lines.error) throw new Error(`lines unavailable: ${lines.error.message}`);
  if (catalog.error) throw new Error(`catalog unavailable: ${catalog.error.message}`);
  if (org.error) throw new Error(`company unavailable: ${org.error.message}`);

  const loose = lines.data.filter((line) => line.area_id === null);
  const card = { estimateId: estimate.id, catalog: catalog.data, readOnly };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{estimate.number}</span>
        <span data-testid="estimate-version">{t("version", { version: estimate.version })}</span>
        <Badge variant="secondary">{t(`statuses.${estimate.status}`)}</Badge>
      </div>
      {versions.data.length > 1 && (
        <nav aria-label={t("versions")} className="flex flex-wrap gap-2">
          {versions.data.map((version) => (
            <Button key={version.id} asChild size="sm" variant={version.id === estimate.id ? "default" : "outline"}>
              <Link href={`/jobs/${job.id}/estimate?v=${version.id}`}>{t("version", { version: version.version })}</Link>
            </Button>
          ))}
        </nav>
      )}
      {locked && (
        <p role="note" className="rounded-lg border p-3 text-sm">
          {t(old ? "readOnlyOld" : "readOnlyStatus")}
        </p>
      )}
      {areas.data.map((area) => (
        <AreaCard key={area.id} {...card} area={area} lines={lines.data.filter((line) => line.area_id === area.id)} />
      ))}
      {!readOnly && (
        // A new key closes and empties the form once the room exists.
        <details key={areas.data.length} className="rounded-lg border border-dashed p-3">
          <summary className="cursor-pointer font-medium">{t("addRoom")}</summary>
          <div data-testid="new-room" className="pt-3">
            <AreaForm estimateId={estimate.id} />
          </div>
        </details>
      )}
      {(!readOnly || loose.length > 0) && <AreaCard {...card} area={null} lines={loose} />}
      {writes && !old && <NewVersionForm jobId={job.id} estimateId={estimate.id} />}
      <TotalsPanel key={estimate.id} lines={lines.data} taxBp={org.data.sales_tax_enabled ? org.data.sales_tax_bp : null} />
    </div>
  );
}
