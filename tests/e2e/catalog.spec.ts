import { expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import { createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const c = en.catalog;

async function enter(page: Page) {
  const owner = track(await createTestUserWithOrg());
  // The test company is inserted directly, so it gets the defaults here.
  expect((await db().rpc("seed_organization_defaults", { p_org: owner.orgId })).error).toBeNull();
  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  await page.goto("/catalog");
  return owner;
}

const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

const row = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });

const saved = async (orgId: string, name: string) =>
  (
    await db()
      .from("catalog_items")
      .select("unit, unit_cost_cents, markup_bp, cost_type, taxable, coverage_sqft_per_unit, active")
      .eq("organization_id", orgId)
      .eq("name", name)
      .single()
  ).data;

test("create an item, edit its price, deactivate and reactivate it", async ({ page }) => {
  const owner = await enter(page);
  await page.getByText(c.new, { exact: true }).click();
  const create = page.getByTestId("new-item");
  await create.getByLabel(c.name, { exact: true }).fill("Quarter round");
  await create.getByLabel(c.unit, { exact: true }).selectOption("lf");
  await create.getByLabel(c.unitCost).fill("1.10");
  await create.getByLabel(c.markup).fill("120");
  await expect(create.getByLabel(c.taxable)).toBeChecked();
  await create.getByLabel(c.costType).selectOption("labor");
  await expect(create.getByLabel(c.taxable)).not.toBeChecked();
  await create.getByLabel(c.costCode).selectOption({ label: "06-200 · Trim & Baseboard" });
  await fits(page);
  await create.getByRole("button", { name: c.create }).click();

  await expect(page.getByText(c.created)).toBeVisible();
  const item = row(page, "Quarter round");
  await expect(item).toBeVisible();
  await expect(create).toBeHidden();
  expect(await saved(owner.orgId, "Quarter round")).toEqual({
    unit: "lf", unit_cost_cents: 110, markup_bp: 12000, cost_type: "labor",
    taxable: false, coverage_sqft_per_unit: null, active: true,
  });

  await item.getByLabel(c.unitCost).fill("$1,234.5");
  await item.getByRole("button", { name: c.save }).click();
  await expect(item.getByRole("status")).toHaveText(c.saved);
  await page.reload();
  await expect(item.getByLabel(c.unitCost)).toHaveValue("1234.50");

  await item.getByRole("button", { name: c.deactivate }).click();
  await expect(item).toHaveCount(0);
  // Still kept for history.
  expect(await saved(owner.orgId, "Quarter round")).toMatchObject({ active: false, unit_cost_cents: 123450 });

  await page.getByLabel(c.show).selectOption("inactive");
  await page.getByRole("button", { name: c.filter }).click();
  await item.getByRole("button", { name: c.reactivate }).click();
  await expect(item).toHaveCount(0);
  expect(await saved(owner.orgId, "Quarter round")).toMatchObject({ active: true });
});

test("an example item gets its real name, unit, cost and markup right in the list", async ({ page }) => {
  const owner = await enter(page);
  await expect(page.getByTestId("catalog-list").getByRole("listitem")).toHaveCount(9);
  await fits(page);

  const item = row(page, "EDIT · LVP material");
  await expect(item.getByText(c.example)).toBeVisible();
  await item.getByLabel(c.name, { exact: true }).fill("LVP Oak");
  await item.getByLabel(c.unit, { exact: true }).selectOption("each");
  await item.getByLabel(c.unitCost).fill("abc");
  await item.getByRole("button", { name: c.save }).click();
  await expect(item.getByRole("alert")).toHaveText(c.errors.invalidCost);
  await item.getByLabel(c.unitCost).fill("62.35");
  await item.getByLabel(c.markup).fill("35");
  await item.getByRole("button", { name: c.save }).click();

  const renamed = row(page, "LVP Oak");
  await expect(renamed).toBeVisible();
  await expect(renamed.getByText(c.example)).toHaveCount(0);
  // Fields kept in the closed "more options" block are not lost.
  expect(await saved(owner.orgId, "LVP Oak")).toEqual({
    unit: "each", unit_cost_cents: 6235, markup_bp: 3500, cost_type: "material",
    taxable: true, coverage_sqft_per_unit: 23.64, active: true,
  });

  await page.getByLabel(c.search).fill("tile");
  await page.getByRole("button", { name: c.filter }).click();
  await expect(page.getByTestId("catalog-list").getByRole("listitem")).toHaveCount(2);
});
