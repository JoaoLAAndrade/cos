import { expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import type { Database } from "../../src/lib/supabase/database.types";
import { addToOrg, createTestUser, createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

type Role = Database["public"]["Enums"]["app_role"];
type Tables = Database["public"]["Tables"];

async function insert(query: PromiseLike<{ data: { id: string } | null; error: { message: string } | null }>) {
  const { data, error } = await query;
  expect(error).toBeNull();
  return data!;
}

/** A company with a job, a catalog item, a budget and a sent invoice of $100.00. */
async function company() {
  const owner = track(await createTestUserWithOrg({ orgName: "Roles Co" }));
  const client = db();
  const org = owner.orgId;
  const customer = await insert(client.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann Customer" }).select("id").single());
  const job = await insert(client.from("jobs").insert({ organization_id: org, customer_id: customer.id, name: "Roles job", deposit_bp: 5000 }).select("id").single());
  await insert(client.from("catalog_items").insert({ organization_id: org, name: "Oak plank", cost_type: "material", unit: "sqft", unit_cost_cents: 500, markup_bp: 2000, taxable: true }).select("id").single());
  const estimate = await insert(client.from("estimates").insert({ organization_id: org, job_id: job.id } as Tables["estimates"]["Insert"]).select("id").single());
  const budget = await insert(client.from("budgets").insert({ organization_id: org, job_id: job.id, estimate_id: estimate.id, contract_total_cents: 10000 }).select("id").single());
  await insert(
    client.from("budget_lines").insert({ organization_id: org, budget_id: budget.id, cost_type: "labor", description: "Install", qty: 1, unit: "each", cost_cents: 7000, price_cents: 10000 } as Tables["budget_lines"]["Insert"]).select("id").single(),
  );
  const invoice = await insert(
    client.from("invoices").insert({ organization_id: org, job_id: job.id, kind: "final", status: "sent", issue_date: "2026-12-03", subtotal_cents: 10000, tax_cents: 0, total_cents: 10000 } as Tables["invoices"]["Insert"]).select("id").single(),
  );
  return { orgId: org, jobId: job.id, invoiceId: invoice.id };
}

async function enterAs(page: Page, orgId: string, role: Role) {
  const user = track(await createTestUser());
  await addToOrg(user.id, orgId, role);
  await signIn(page, user.email, user.password);
  await expect(page.getByRole("heading", { name: "Roles Co" })).toBeVisible();
}

test("field has no catalog and no invoices", async ({ page }) => {
  const { orgId, jobId } = await company();
  await enterAs(page, orgId, "field");
  await expect(page.getByTestId("bottom-nav").getByRole("link", { name: en.jobs.title })).toBeVisible();
  await expect(page.getByRole("link", { name: en.catalog.title })).toHaveCount(0);
  await page.goto(`/jobs/${jobId}`);
  await expect(page.getByRole("link", { name: en.jobs.tabs.logs })).toBeVisible();
  await expect(page.getByRole("link", { name: en.jobs.tabs.invoices })).toHaveCount(0);
  for (const path of [`/jobs/${jobId}/invoices`, `/jobs/${jobId}/costing`, "/catalog"]) {
    expect((await page.goto(path))!.status(), path).toBe(404);
  }
});

test("a project manager sees cost, never the contract or the profit", async ({ page }) => {
  const { orgId, jobId } = await company();
  await enterAs(page, orgId, "pm");
  await page.goto(`/jobs/${jobId}/costing`);
  await expect(page.getByText(en.costing.plannedCost, { exact: true })).toBeVisible();
  await expect(page.getByTestId("costing-planned")).toHaveText("$70.00");
  for (const key of ["costing-profit", "costing-sold", "costing-received", "costing-margin"]) await expect(page.getByTestId(key)).toHaveCount(0);
  await expect(page.getByText("$100.00")).toHaveCount(0);

  await page.goto(`/jobs/${jobId}/budget`);
  await expect(page.getByTestId("budget-cost")).toHaveText("$70.00");
  await expect(page.getByText("$100.00")).toHaveCount(0);
});

test("accounting records a payment and cannot change a catalog price", async ({ page }) => {
  const { orgId, jobId, invoiceId } = await company();
  await enterAs(page, orgId, "accounting");
  await page.goto(`/jobs/${jobId}/invoices/${invoiceId}`);
  await page.getByRole("button", { name: en.invoices.recordPayment }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(en.invoices.amount).fill("100.00");
  await dialog.getByRole("button", { name: en.invoices.savePayment }).click();
  await expect(page.getByTestId("invoice-status")).toHaveText(en.invoices.statuses.paid);

  await page.goto("/catalog");
  await expect(page.getByRole("listitem", { name: "Oak plank" })).toBeVisible();
  await expect(page.getByRole("button", { name: en.catalog.save })).toHaveCount(0);
});

test("the members screen offers the five roles", async ({ page }) => {
  const owner = track(await createTestUserWithOrg({ orgName: "Roles Co" }));
  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: "Roles Co" })).toBeVisible();
  await page.goto("/settings/members");
  await expect(page.getByLabel(en.settings.newMemberRole).locator("option")).toHaveText(Object.values(en.settings.roles));
});
