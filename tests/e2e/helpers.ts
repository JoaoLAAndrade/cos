import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Page } from "@playwright/test";
import type { Database } from "../../src/lib/supabase/database.types";

export function db() {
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
  const client = db();
  const email = `e2e-${randomBytes(6).toString("hex")}@example.com`;
  const password = `Pw-${randomBytes(12).toString("base64url")}`;
  const { data, error } = await client.auth.admin.createUser({ email, password, email_confirm: true });
  check(error);
  const id = data.user!.id;

  if (options.mustChangePassword) {
    check((await client.from("profiles").update({ must_change_password: true }).eq("id", id)).error);
  }

  return {
    id,
    email,
    password,
    async cleanup() {
      let kept = false;
      const memberships = await client.from("memberships").select("organization_id").eq("user_id", id);
      check(memberships.error);
      for (const { organization_id } of memberships.data ?? []) {
        // Deleting a company does not delete its files.
        const logos = await client.storage.from("logos").list(organization_id);
        check(logos.error);
        const paths = (logos.data ?? []).map((file) => `${organization_id}/${file.name}`);
        if (paths.length) check((await client.storage.from("logos").remove(paths)).error);
        const files = await client.from("files").select("storage_path").eq("organization_id", organization_id);
        check(files.error);
        if (files.data!.length) check((await client.storage.from("job-files").remove(files.data!.map((f) => f.storage_path))).error);
        const papers = await client.from("contact_compliance_documents").select("storage_path").eq("organization_id", organization_id);
        check(papers.error);
        if (papers.data!.length) check((await client.storage.from("compliance").remove(papers.data!.map((d) => d.storage_path))).error);
        // A signed document can never be deleted, and neither can its company:
        // that test company stays in the test project, with a user who cannot sign in.
        const signed = await client.from("signatures").select("id").eq("organization_id", organization_id).limit(1);
        check(signed.error);
        // Neither can a purchase order that left draft.
        const sent = await client.from("purchase_orders").select("id").eq("organization_id", organization_id).neq("status", "draft").limit(1);
        check(sent.error);
        if (signed.data!.length || sent.data!.length) {
          kept = true;
          continue;
        }
        check((await client.from("lien_waivers").delete().eq("organization_id", organization_id)).error);
        check((await client.from("bill_payments").delete().eq("organization_id", organization_id)).error);
        check((await client.from("bills").delete().eq("organization_id", organization_id)).error);
        check((await client.from("purchase_orders").delete().eq("organization_id", organization_id)).error);
        check((await client.from("proposals").delete().eq("organization_id", organization_id)).error);
        check((await client.from("change_orders").delete().eq("organization_id", organization_id)).error);
        check((await client.from("organizations").delete().eq("id", organization_id)).error);
      }
      if (kept) check((await client.auth.admin.updateUserById(id, { ban_duration: "876000h" })).error);
      else check((await client.auth.admin.deleteUser(id)).error);
    },
  };
}

export async function createTestUserWithOrg(
  options: { mustChangePassword?: boolean; orgName?: string; locale?: "en" | "pt-BR" } = {},
): Promise<TestUser & { orgId: string }> {
  const user = await createTestUser(options);
  const client = db();
  const org = await client.from("organizations").insert({ name: options.orgName ?? "E2E Co" }).select("id").single();
  check(org.error);
  const orgId = org.data!.id;
  check((await client.from("memberships").insert({ user_id: user.id, organization_id: orgId, role: "owner" })).error);
  if (options.locale) {
    check((await client.from("profiles").update({ locale: options.locale }).eq("id", user.id)).error);
  }
  return { ...user, orgId };
}

export async function addToOrg(userId: string, orgId: string, role: Database["public"]["Enums"]["app_role"]) {
  check((await db().from("memberships").insert({ user_id: userId, organization_id: orgId, role })).error);
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
}
