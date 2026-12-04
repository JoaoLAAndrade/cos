import { expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import { signIn, type TestUser } from "./helpers";
import { company } from "./seed";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  // Newest first: members leave before the owner removes the company.
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const d = en.dashboard;
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

async function enter(page: Page, user: TestUser) {
  await page.context().clearCookies();
  await signIn(page, user.email, user.password);
  await expect(page.getByRole("heading", { name: "Board Co" })).toBeVisible();
}

test("each role gets its own dashboard", async ({ page }) => {
  test.setTimeout(180_000);
  expect(page.viewportSize()!.width).toBe(390);
  const people = await company(track);
  const value = (key: string) => page.getByTestId(`dashboard-${key}`);
  const money = [
    ["receivable", "$2,000.00"], ["overdue", "$2,000.00"], ["payable", "$500.00"], ["due7", "$500.00"],
    ["sold-month", "$10,000.00"], ["sold-year", "$10,000.00"], ["collected", "$2,000.00"],
  ] as const;

  await enter(page, people.owner);
  const ownerAlerts = value("alerts");
  await expect(ownerAlerts.getByRole("listitem", { name: d.alerts.coi_expired })).toContainText("Floor Guys");
  await expect(ownerAlerts.getByRole("listitem", { name: d.alerts.w9_missing })).toContainText("Floor Guys");
  await expect(ownerAlerts.getByRole("listitem", { name: d.alerts.bills_waiting })).toContainText("$700.00");
  await expect(ownerAlerts.getByRole("listitem", { name: d.alerts.forgot })).toContainText("Fred Field");
  await fits(page);
  await page.goto("/dashboard");
  for (const [key, amount] of money) await expect(value(key)).toHaveText(amount);
  const profit = value("profit").getByRole("listitem", { name: "Lee kitchen" });
  await expect(profit.getByTestId("profit-planned")).toHaveText("$4,000.00");
  await expect(profit.getByTestId("profit-real")).toHaveText("$500.00");
  await fits(page);

  await enter(page, people.accounting);
  await expect(value("alerts").getByRole("listitem", { name: d.alerts.coi_expired })).toContainText("Floor Guys");
  await page.goto("/dashboard");
  for (const [key, amount] of money) await expect(value(key)).toHaveText(amount);
  await expect(value("profit")).toHaveCount(0);
  await expect(page.getByText(d.profit.title)).toHaveCount(0);
  await fits(page);

  await enter(page, people.pm);
  await expect(value("alerts").getByRole("listitem", { name: d.alerts.forgot })).toContainText("Fred Field");
  await expect(value("alerts").getByRole("listitem", { name: d.alerts.coi_expired })).toContainText("Floor Guys");
  await expect(value("alerts").getByRole("listitem", { name: d.alerts.w9_missing })).toHaveCount(0);
  await fits(page);
  await page.goto("/dashboard");
  const cost = value("costs").getByRole("listitem", { name: "Lee kitchen" });
  await expect(cost.getByTestId("cost-planned")).toHaveText("$6,000.00");
  await expect(cost.getByTestId("cost-spent")).toHaveText("$1,500.00");
  await expect(value("late-tasks")).toContainText("Sand the floor");
  await expect(value("late-tasks")).not.toContainText("Seal the grout");
  await expect(value("on-clock")).toContainText("Paula Manager");
  await expect(value("on-clock")).not.toContainText("Fred Field");
  await expect(value("orders")).toContainText("Floor Guys");
  await expect(value("receivable")).toHaveCount(0);
  await expect(value("profit")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("$10,000.00");
  await fits(page);

  await enter(page, people.field);
  await expect(page.getByRole("button", { name: en.time.clockOut, exact: true })).toBeVisible();
  await expect(value("my-today")).toContainText("Sand the floor");
  await expect(value("my-today")).toContainText("Seal the grout");
  await expect(value("my-week")).toContainText("Hang the doors");
  await expect(value("alerts")).toHaveCount(0);
  expect(await page.locator("body").innerText()).not.toContain("$");
  await fits(page);
  // The clock works from here.
  await page.getByRole("button", { name: en.time.clockOut, exact: true }).click();
  await expect(page.getByRole("button", { name: en.time.clockIn, exact: true })).toBeVisible();
});
