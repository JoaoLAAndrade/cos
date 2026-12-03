import type { NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { getMembership } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { toCsv } from "@/lib/time/entries";
import { loadTimeReport } from "@/lib/time/report";

/** Hours and days of a period as a spreadsheet file. */
export async function GET(request: NextRequest) {
  const { orgId, role } = await getMembership();
  if (!can(role, "time.readAll")) return new Response("Not found", { status: 404 });
  const t = await getTranslations("time");
  const params = request.nextUrl.searchParams;
  const { range, totals } = await loadTimeReport(orgId, params.get("start"), params.get("end"), t("formerMember"));
  return new Response(toCsv(totals), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="time-${range.start}-${range.end}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
