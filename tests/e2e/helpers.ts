import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Page } from "@playwright/test";
import type { Database } from "../../src/lib/supabase/database.types";

function admin() {
  const url = process.env.E2E_SUPABASE_URL;
  const key = process.env.E2E_SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("E2E_SUPABASE_URL / E2E_SUPABASE_SECRET_KEY missing in .env.local");
  return createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function check(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

export type TestUser = { id: string; email: string; password: string; cleanup(): Promise<void> };

export async function createTestUser(options: { mustChangePassword?: boolean } = {}): Promise<TestUser> {
  const db = admin();
  const email = `e2e-${randomBytes(6).toString("hex")}@example.com`;
  const password = `Pw-${randomBytes(12).toString("base64url")}`;
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  check(error);
  const id = data.user!.id;

  if (options.mustChangePassword) {
    check((await db.from("profiles").update({ must_change_password: true }).eq("id", id)).error);
  }

  return {
    id,
    email,
    password,
    async cleanup() {
      const memberships = await db.from("memberships").select("organization_id").eq("user_id", id);
      check(memberships.error);
      for (const { organization_id } of memberships.data ?? []) {
        check((await db.from("organizations").delete().eq("id", organization_id)).error);
      }
      check((await db.auth.admin.deleteUser(id)).error);
    },
  };
}

export async function createTestUserWithOrg(
  options: { mustChangePassword?: boolean; orgName?: string; locale?: "en" | "pt-BR" } = {},
): Promise<TestUser & { orgId: string }> {
  const user = await createTestUser(options);
  const db = admin();
  const org = await db.from("organizations").insert({ name: options.orgName ?? "E2E Co" }).select("id").single();
  check(org.error);
  const orgId = org.data!.id;
  check((await db.from("memberships").insert({ user_id: user.id, organization_id: orgId, role: "owner" })).error);
  if (options.locale) {
    check((await db.from("profiles").update({ locale: options.locale }).eq("id", user.id)).error);
  }
  return { ...user, orgId };
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
}
