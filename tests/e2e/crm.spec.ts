import { expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import { createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const c = en.contacts;
const j = en.jobs;

async function enter(page: Page) {
  const owner = track(await createTestUserWithOrg());
  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  return owner;
}

const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

test("the app uses a sans-serif font", async ({ page }) => {
  await page.goto("/login");
  const family = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(family).toMatch(/Geist.*sans-serif/);
});

test("create a customer, then a job linked to it, and change its status", async ({ page }) => {
  const owner = await enter(page);
  await page.goto("/contacts");
  await page.getByText(c.new, { exact: true }).click();
  await page.getByLabel(c.type, { exact: true }).selectOption("customer");
  await page.getByLabel(c.name, { exact: true }).fill("Ann Customer");
  await page.getByLabel(c.phone).fill("404-555-0100");
  await page.getByRole("button", { name: c.create }).click();
  await expect(page).toHaveURL(/\/contacts\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Ann Customer", level: 1 })).toBeVisible();
  await fits(page);

  await page.getByLabel(en.common.addressFields.city).fill("Marietta");
  await page.getByRole("button", { name: c.save }).click();
  await expect(page.getByRole("status")).toHaveText(c.saved);

  await page.goto("/jobs");
  await page.getByRole("link", { name: j.new }).click();
  await page.getByLabel(j.customer).selectOption({ label: "Ann Customer" });
  await page.getByLabel(j.name, { exact: true }).fill("Lee kitchen floor");
  await expect(page.getByLabel(j.depositPercent)).toHaveValue("50");
  await page.getByLabel(j.startDate).fill("2026-12-15");
  await fits(page);
  await page.getByRole("button", { name: j.create }).click();

  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}$/);
  const jobUrl = page.url();
  await expect(page.getByRole("heading", { name: "Lee kitchen floor", level: 1 })).toBeVisible();
  await expect(page.getByText("12/15/2026")).toBeVisible();
  await fits(page);

  await page.getByText(j.waiverDetails.title, { exact: true }).click();
  await page.getByLabel(j.waiverDetails.county).fill("Cobb");
  await page.getByLabel(j.waiverDetails.hiredBy).fill("Big Builder LLC");
  await fits(page);
  await page.getByRole("button", { name: j.waiverDetails.save }).click();
  await expect(page.getByRole("status")).toHaveText(j.saved);
  const details = await db().from("jobs").select("property_county, hired_by_name, property_city").eq("organization_id", owner.orgId).single();
  expect(details.data).toEqual({ property_county: "Cobb", hired_by_name: "Big Builder LLC", property_city: null });

  await page.goto("/jobs");
  const row = page.getByRole("listitem").filter({ hasText: "Lee kitchen floor" });
  await expect(row).toContainText(j.statuses.lead);
  await expect(row).toContainText("Ann Customer");
  await fits(page);

  await page.goto(jobUrl);
  await page.getByLabel(j.status).selectOption("sold");
  await page.getByRole("button", { name: j.changeStatus }).click();
  await expect(page.getByRole("status")).toHaveText(j.saved);
  const { data } = await db().from("jobs").select("status, deposit_bp").eq("organization_id", owner.orgId).single();
  expect(data).toEqual({ status: "sold", deposit_bp: 5000 });

  await page.getByRole("link", { name: j.tabs.budget }).click();
  await expect(page).toHaveURL(`${jobUrl}/budget`);
  await page.getByRole("link", { name: j.tabs.logs }).click();
  await expect(page).toHaveURL(`${jobUrl}/logs`);
  await fits(page);
  expect((await page.goto(`${jobUrl}/nonsense`))!.status()).toBe(404);
});

test("contacts are filtered by type and searched by name", async ({ page }) => {
  const owner = await enter(page);
  const inserted = await db().from("contacts").insert([
    { organization_id: owner.orgId, type: "customer", name: "Alice Floors" },
    { organization_id: owner.orgId, type: "vendor", name: "Bob Supply" },
    { organization_id: owner.orgId, type: "vendor", name: "Carol Tile" },
  ]);
  expect(inserted.error).toBeNull();
  await page.goto("/contacts");
  const rows = page.getByTestId("contact-list").getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await fits(page);

  await page.getByLabel(c.filterType).selectOption("vendor");
  await page.getByRole("button", { name: c.filter }).click();
  await expect(rows).toHaveCount(2);

  await page.getByLabel(c.search).fill("carol");
  await page.getByRole("button", { name: c.filter }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Carol Tile");

  await page.getByLabel(c.search).fill("zzz");
  await page.getByRole("button", { name: c.filter }).click();
  await expect(page.getByText(c.empty)).toBeVisible();
});

test("a job or contact of another company is a 404", async ({ page }) => {
  const other = track(await createTestUserWithOrg({ orgName: "Other Co" }));
  const contact = await db()
    .from("contacts")
    .insert({ organization_id: other.orgId, type: "customer", name: "Secret Client" })
    .select("id")
    .single();
  const job = await db()
    .from("jobs")
    .insert({ organization_id: other.orgId, customer_id: contact.data!.id, name: "Secret Job", deposit_bp: 5000 })
    .select("id")
    .single();
  expect(job.error).toBeNull();

  await enter(page);
  for (const path of [`/jobs/${job.data!.id}`, `/jobs/${job.data!.id}/estimate`, `/contacts/${contact.data!.id}`, "/jobs/abc"]) {
    expect((await page.goto(path))!.status(), path).toBe(404);
    await expect(page.getByText(/Secret/)).toHaveCount(0);
  }
});
