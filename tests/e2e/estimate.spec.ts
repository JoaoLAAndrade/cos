import { expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import { estimateTotals, lineQuantity, priceLine } from "../../src/lib/estimating/calc";
import { defaultQtyMode } from "../../src/lib/estimating/line";
import { formatUSD } from "../../src/lib/format";
import { createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const e = en.estimates;
const usd = (cents: number) => formatUSD(cents, "en");

async function enter(page: Page) {
  const owner = track(await createTestUserWithOrg());
  const client = db();
  expect((await client.rpc("seed_organization_defaults", { p_org: owner.orgId })).error).toBeNull();
  const customer = await client
    .from("contacts")
    .insert({ organization_id: owner.orgId, type: "customer", name: "Ann Customer" })
    .select("id")
    .single();
  const job = await client
    .from("jobs")
    .insert({ organization_id: owner.orgId, customer_id: customer.data!.id, name: "Lee living room", deposit_bp: 5000 })
    .select("id")
    .single();
  expect(job.error).toBeNull();
  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  await page.goto(`/jobs/${job.data!.id}/estimate`);
  return { ...owner, jobId: job.data!.id };
}

const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

async function catalogItem(orgId: string, name: string) {
  const { data, error } = await db()
    .from("catalog_items")
    .select("cost_type, unit_cost_cents, markup_bp, taxable, coverage_sqft_per_unit")
    .eq("organization_id", orgId)
    .eq("name", name)
    .single();
  expect(error).toBeNull();
  return data!;
}

/** What the library says the two flooring lines and the haul away line must total. */
async function expected(orgId: string, wasteBp: number, extra: { costCents: number; priceCents: number }[] = []) {
  const lines = [];
  for (const name of ["EDIT · LVP material", "EDIT · LVP install labor"]) {
    const item = await catalogItem(orgId, name);
    const qty = lineQuantity({
      qtyMode: defaultQtyMode(item.cost_type, "sqft", true, null),
      manualQty: null,
      areaSqft: 300,
      wasteBp,
      coverageSqftPerUnit: item.coverage_sqft_per_unit,
    });
    lines.push({ qty, taxable: item.taxable, ...priceLine({ qty, unitCostCents: item.unit_cost_cents, markupBp: item.markup_bp }) });
  }
  const totals = estimateTotals([...lines, ...extra.map((line) => ({ ...line, taxable: false }))], null);
  return { lines, totals };
}

async function expectTotals(page: Page, totals: ReturnType<typeof estimateTotals>) {
  await expect(page.getByTestId("total-cost")).toHaveText(usd(totals.costCents));
  await expect(page.getByTestId("total-price")).toHaveText(usd(totals.priceCents));
  await expect(page.getByTestId("total-profit")).toHaveText(usd(totals.grossProfitCents));
  await expect(page.getByTestId("total-margin")).toHaveText(`${totals.marginBp / 100}%`);
  await expect(page.getByTestId("total-total")).toHaveText(usd(totals.totalCents));
}

async function addRoom(page: Page) {
  await page.getByRole("button", { name: e.create }).click();
  await page.locator("summary").getByText(e.addRoom).click();
  const form = page.getByTestId("new-room");
  await form.getByLabel(e.roomName).fill("Living Room");
  await form.getByLabel(e.lengthFt).fill("20");
  await form.getByLabel(e.widthFt).fill("15");
  await expect(form.getByLabel(e.wastePercent)).toHaveValue("10");
  await expect(form.getByTestId("area-preview")).toHaveText("300 sq ft + 10% waste = 330 sq ft of material");
  await form.getByRole("button", { name: e.addRoom }).click();
  return page.getByRole("region", { name: "Living Room" });
}

async function addFromCatalog(page: Page, room: ReturnType<Page["getByRole"]>, names: string[]) {
  await room.getByRole("button", { name: e.addItem }).click();
  const dialog = page.getByRole("dialog");
  for (const name of names) {
    await dialog.getByRole("button", { name }).click();
    await expect(dialog.getByRole("status")).toHaveText(e.added.replace("{name}", name));
  }
  await fits(page);
  await dialog.getByRole("button", { name: e.done }).click();
  await expect(dialog).toBeHidden();
}

test("build a room estimate, change the waste, add a free line and make a new version", async ({ page }) => {
  const owner = await enter(page);
  const room = await addRoom(page);
  await expect(room).toBeVisible();
  await expect
    .poll(async () => (await db().from("jobs").select("status").eq("id", owner.jobId).single()).data?.status)
    .toBe("estimating");

  await addFromCatalog(page, room, ["EDIT · LVP material", "EDIT · LVP install labor"]);
  const material = room.getByRole("listitem", { name: "EDIT · LVP material" });
  const labor = room.getByRole("listitem", { name: "EDIT · LVP install labor" });
  await expect(material.getByTestId("line-math")).toContainText("14 box ×");
  await expect(labor.getByTestId("line-math")).toContainText("300 sq ft ×");
  const ten = await expected(owner.orgId, 1000);
  await expect(room.getByTestId("group-material")).toContainText(usd(ten.lines[0].priceCents));
  await expect(room.getByTestId("group-labor")).toContainText(usd(ten.lines[1].priceCents));
  await expectTotals(page, ten.totals);
  await fits(page);

  // Changing the waste recalculates every line of the room.
  await room.getByText(e.editRoom, { exact: true }).click();
  await room.getByLabel(e.wastePercent).fill("5");
  await room.getByRole("button", { name: e.saveRoom }).click();
  await expect(labor.getByTestId("line-math")).toContainText("300 sq ft ×");
  // Labor can still be switched to include the waste, line by line (D14).
  await labor.getByText(e.editLine, { exact: true }).click();
  await expect(labor.getByLabel(e.qtyMode, { exact: true })).toHaveValue("area");
  await labor.getByLabel(e.qtyMode, { exact: true }).selectOption("area_with_waste");
  await labor.getByRole("button", { name: e.saveLine }).click();
  await expect(labor.getByTestId("line-math")).toContainText("315 sq ft ×");
  await labor.getByLabel(e.qtyMode, { exact: true }).selectOption("area");
  await labor.getByRole("button", { name: e.saveLine }).click();
  await expect(labor.getByTestId("line-math")).toContainText("300 sq ft ×");
  await labor.getByText(e.editLine, { exact: true }).click();
  await expect(material.getByTestId("line-math")).toContainText("14 box ×");
  const five = await expected(owner.orgId, 500);
  await expectTotals(page, five.totals);

  // A free line with a typed quantity, outside any room.
  const loose = page.getByRole("region", { name: e.noRoom });
  await loose.getByRole("button", { name: e.addItem }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText(e.customLine, { exact: true }).click();
  await dialog.getByLabel(e.description).fill("Haul away");
  await dialog.getByLabel(e.manualQty.replace("{unit}", en.catalog.units.each)).fill("1");
  await dialog.getByLabel(e.unitCost).fill("150");
  await dialog.getByLabel(e.markup).fill("20");
  await dialog.getByRole("button", { name: e.addLine }).click();
  await expect(dialog.getByRole("status")).toHaveText(e.added.replace("{name}", "Haul away"));
  await dialog.getByRole("button", { name: e.done }).click();
  const haul = loose.getByRole("listitem", { name: "Haul away" });
  await expect(haul.getByTestId("line-math")).toHaveText("1 each × $180.00");
  const all = await expected(owner.orgId, 500, [{ costCents: 15000, priceCents: 18000 }]);
  await expectTotals(page, all.totals);

  // The totals stay on screen, above the phone's navigation bar.
  await page.evaluate(() => window.scrollTo(0, 0));
  const totals = (await page.getByTestId("totals").boundingBox())!;
  const nav = (await page.getByTestId("bottom-nav").boundingBox())!;
  expect(totals.y).toBeGreaterThan(0);
  expect(totals.y + totals.height).toBeLessThanOrEqual(nav.y + 1);
  await fits(page);
  await page.screenshot({ path: "test-results/estimate-390.png" });

  // Version 2 is a copy; version 1 is read only.
  await page.getByRole("button", { name: e.newVersion }).click();
  await expect(page.getByTestId("estimate-version")).toHaveText(e.version.replace("{version}", "2"));
  await expectTotals(page, all.totals);
  await haul.getByText(e.editLine, { exact: true }).click();
  await haul.getByRole("button", { name: e.deleteLine }).click();
  await expect(haul).toHaveCount(0);
  await expectTotals(page, five.totals);

  await page.getByRole("link", { name: e.version.replace("{version}", "1") }).click();
  await expect(page.getByText(e.readOnlyOld)).toBeVisible();
  await expect(haul).toBeVisible();
  await expect(page.getByRole("button", { name: e.addItem })).toHaveCount(0);
  await expect(page.getByText(e.editRoom, { exact: true })).toHaveCount(0);
  await expect(page.getByText(e.editLine, { exact: true })).toHaveCount(0);
  await expect(page.getByText(e.addRoom, { exact: true })).toHaveCount(0);
  await expectTotals(page, all.totals);
});

test("deleting a room keeps its items with their quantities", async ({ page }) => {
  await enter(page);
  const room = await addRoom(page);
  await addFromCatalog(page, room, ["EDIT · LVP install labor"]);
  await room.getByText(e.editRoom, { exact: true }).click();
  await room.getByText(e.deleteRoom, { exact: true }).click();
  await room.getByRole("button", { name: e.confirmDeleteRoom }).click();
  await expect(room).toHaveCount(0);
  const kept = page.getByRole("region", { name: e.noRoom }).getByRole("listitem", { name: "EDIT · LVP install labor" });
  await expect(kept.getByTestId("line-math")).toContainText("300 sq ft ×");
});
