import { expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import type { Database } from "../../src/lib/supabase/database.types";
import { addToOrg, createTestUser, createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

type Tables = Database["public"]["Tables"];

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  // Newest first: members leave before the owner removes the company.
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const p = en.purchasing;
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

async function row(query: PromiseLike<{ data: { id: string } | null; error: { message: string } | null }>) {
  const { data, error } = await query;
  expect(error).toBeNull();
  return data!.id;
}

/** A company with a sub and a job whose budget has two lines; cost and price differ. */
async function company() {
  const owner = track(await createTestUserWithOrg({ orgName: "Buy Co" }));
  const client = db();
  const org = owner.orgId;
  const customer = await row(client.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann" }).select("id").single());
  await row(client.from("contacts").insert({ organization_id: org, type: "sub", name: "Floor Guys" }).select("id").single());
  const jobId = await row(client.from("jobs").insert({ organization_id: org, customer_id: customer, name: "Lee floors", deposit_bp: 5000 }).select("id").single());
  const estimate = await row(client.from("estimates").insert({ organization_id: org, job_id: jobId } as Tables["estimates"]["Insert"]).select("id").single());
  const budget = await row(client.from("budgets").insert({ organization_id: org, job_id: jobId, estimate_id: estimate, contract_total_cents: 99999 }).select("id").single());
  const lines = await client.from("budget_lines").insert([
    { organization_id: org, budget_id: budget, cost_type: "labor", description: "Install floor", qty: 100, unit: "sqft", cost_cents: 25000, price_cents: 43210 },
    { organization_id: org, budget_id: budget, cost_type: "material", description: "Oak plank", qty: 10, unit: "each", cost_cents: 12000, price_cents: 56789 },
  ] as Tables["budget_lines"]["Insert"][]);
  expect(lines.error).toBeNull();
  return { orgId: org, jobId };
}

async function enterAs(page: Page, orgId: string, role: "pm" | "accounting" | "field") {
  const user = track(await createTestUser());
  await addToOrg(user.id, orgId, role);
  await page.context().clearCookies();
  await signIn(page, user.email, user.password);
  await expect(page.getByRole("heading", { name: "Buy Co" })).toBeVisible();
}

test("a project manager sends a work order from the budget; accounting reads it; field never sees it", async ({ page }) => {
  expect(page.viewportSize()!.width).toBe(390);
  const { orgId, jobId } = await company();
  const list = `/jobs/${jobId}/purchase-orders`;

  await enterAs(page, orgId, "pm");
  await page.goto(`/jobs/${jobId}`);
  await page.getByRole("link", { name: en.jobs.tabs.purchaseOrders, exact: true }).click();
  await expect(page.getByText(p.none)).toBeVisible();
  const create = page.getByRole("form", { name: p.new });
  await create.getByLabel(p.vendor).selectOption({ label: `Floor Guys (${en.contacts.types.sub})` });
  await create.getByLabel(p.kind).selectOption("work_order");
  await create.getByLabel(p.scope).fill("Install oak floors");
  await create.getByRole("button", { name: p.create }).click();
  await expect(page.getByText("PO-1001")).toBeVisible();
  const orderUrl = page.url();

  // Nothing to send yet.
  await page.getByRole("button", { name: p.send, exact: true }).click();
  await expect(page.getByText(p.errors.noLines)).toBeVisible();

  const picker = page.getByRole("form", { name: p.fromBudget });
  await expect(picker).toContainText("$250.00");
  await expect(page.getByText("$432.10")).toHaveCount(0);
  await expect(page.getByText("$567.89")).toHaveCount(0);
  await picker.getByRole("checkbox", { name: /Install floor/ }).check();
  await picker.getByRole("checkbox", { name: /Oak plank/ }).check();
  await picker.getByRole("button", { name: p.addSelected }).click();
  const lines = page.getByTestId("po-lines").getByRole("listitem");
  await expect(lines).toHaveCount(2);
  await expect(page.getByTestId("po-total")).toHaveText("$370.00");

  // A line typed by hand, edited and removed again.
  await page.locator("summary").filter({ hasText: p.addLine }).click();
  const manual = page.getByRole("form", { name: p.addLine });
  await manual.getByLabel(p.description).fill("Haul away");
  await manual.getByLabel(p.qty).fill("2");
  await manual.getByLabel(p.unitCost).fill("15.50");
  await manual.getByRole("button", { name: p.addLine }).click();
  const extra = lines.filter({ hasText: "Haul away" });
  await expect(extra).toContainText("$31.00");
  await extra.getByText(p.editLine, { exact: true }).click();
  await extra.getByLabel(p.qty).fill("3");
  await extra.getByRole("button", { name: p.saveLine }).click();
  await expect(page.getByTestId("po-total")).toHaveText("$416.50");
  await extra.getByRole("button", { name: p.deleteLine }).click();
  await expect(lines).toHaveCount(2);
  await fits(page);

  await page.getByRole("button", { name: p.send, exact: true }).click();
  await expect(page.getByTestId("po-status")).toHaveText(p.statuses.sent);
  await expect(page.getByText(p.editLine, { exact: true })).toHaveCount(0);
  await expect(page.getByText(p.addLine, { exact: true })).toHaveCount(0);
  await expect(page.getByRole("form", { name: p.fromBudget })).toHaveCount(0);
  await expect(page.getByTestId("po-total")).toHaveText("$370.00");

  const download = page.getByRole("link", { name: p.download });
  const href = (await download.getAttribute("href"))!;
  const pdf = await page.request.get(href);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-disposition"]).toContain("PO-1001.pdf");
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
  await fits(page);

  const stored = await db().from("purchase_orders").select("status, snapshot").eq("organization_id", orgId).single();
  expect(stored.data!.status).toBe("sent");
  expect(JSON.stringify(stored.data!.snapshot)).not.toMatch(/43210|56789|99999|price|markup/i);

  await enterAs(page, orgId, "accounting");
  await page.goto(list);
  await expect(page.getByRole("form", { name: p.new })).toHaveCount(0);
  await expect(page.getByRole("listitem", { name: "PO-1001" })).toContainText("$370.00");
  await page.goto(orderUrl);
  await expect(page.getByTestId("po-lines").getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("link", { name: p.download })).toBeVisible();
  await expect(page.getByRole("button", { name: p.void })).toHaveCount(0);
  await expect(page.getByRole("button", { name: p.send, exact: true })).toHaveCount(0);

  await enterAs(page, orgId, "field");
  await page.goto(`/jobs/${jobId}`);
  await expect(page.getByRole("link", { name: en.jobs.tabs.logs })).toBeVisible();
  await expect(page.getByRole("link", { name: en.jobs.tabs.purchaseOrders, exact: true })).toHaveCount(0);
  await page.goto(orderUrl);
  await expect(page.getByText("Floor Guys")).toHaveCount(0);
  expect((await page.request.get(href)).status()).toBe(404);

  await enterAs(page, orgId, "pm");
  await page.goto(orderUrl);
  await page.getByRole("button", { name: p.void }).click();
  await expect(page.getByTestId("po-status")).toHaveText(p.statuses.void);
  await expect(page.getByRole("button", { name: p.void })).toHaveCount(0);
});
