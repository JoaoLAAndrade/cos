import type { NextRequest } from "next/server";
import { getMembership } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { report1099Csv } from "@/lib/tax/report-1099";
import { load1099Report } from "@/lib/tax/server";

/** The 1099-NEC report as a spreadsheet file. */
export async function GET(request: NextRequest) {
  const { orgId, role } = await getMembership();
  if (!can(role, "report1099.read")) return new Response("Not found", { status: 404 });
  const { year, rows } = await load1099Report(orgId, request.nextUrl.searchParams.get("year"));
  return new Response(report1099Csv(year, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="1099-nec-${year}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
