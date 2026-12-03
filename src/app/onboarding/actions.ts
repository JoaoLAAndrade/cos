"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { listOrgIds, ORG_COOKIE, requireUser } from "@/lib/auth/active-org";
import { SESSION_COOKIE_OPTIONS } from "@/lib/auth/cookies";
import { createServerSupabase } from "@/lib/supabase/server";

export async function createCompany(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { userId } = await requireUser();
  const name = String(form.get("name") ?? "").trim();
  if (!name) return { ok: false, error: "companyNameRequired" };
  // A double submit must not leave the user with two companies.
  if ((await listOrgIds(userId)).length > 0) redirect("/");

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("create_organization", { p_name: name });
  if (error) return { ok: false, error: "generic" };
  (await cookies()).set(ORG_COOKIE, data, { ...SESSION_COOKIE_OPTIONS, httpOnly: true });
  redirect("/");
}
