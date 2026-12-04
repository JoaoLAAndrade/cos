import { expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import { createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";
import { company, ok, plus, row } from "./seed";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  // Newest first: members leave before the owner removes the company.
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const h = en.home;
const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);

async function enter(page: Page, user: TestUser, company = "Board Co") {
  await page.context().clearCookies();
  await signIn(page, user.email, user.password);
  await expect(page.getByRole("heading", { name: company })).toBeVisible();
}

const shortcuts = (page: Page) => page.getByTestId("home-shortcuts").getByRole("link");

test("each role gets its own home and dashboard", async ({ page }) => {
  test.setTimeout(240_000);
  const people = await company(track);
  await ok(db().from("profiles").update({ full_name: "Olivia Owner" }).eq("id", people.owner.id));
  const value = (key: string) => page.getByTestId(`dashboard-${key}`);
  const s = h.shortcuts;

  await enter(page, people.owner);
  await expect(page.getByTestId("home-greeting")).toContainText("Olivia");
  await expect(shortcuts(page)).toHaveText([s.newJob, s.newEstimate, s.clock, s.payment, s.expense, s.photo]);
  await expect(page.getByTestId("home-tasks")).toContainText("Sand the floor");
  await expect(page.getByTestId("home-tasks")).toContainText("Seal the grout");
  await expect(page.getByTestId("home-tasks")).not.toContainText("Hang the doors");
  await expect(page.getByTestId("home-on-clock")).toContainText("Paula Manager");
  await expect(page.getByTestId("home-bills-due")).toContainText("$500.00");
  await fits(page);
  // A shortcut that needs a job asks which one, then opens that screen.
  await shortcuts(page).filter({ hasText: s.newEstimate }).click();
  await expect(page).toHaveURL(/next=estimate/);
  await page.getByRole("link", { name: /Lee kitchen/ }).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${people.jobId}/estimate$`));

  await page.goto("/dashboard");
  await expect(value("profit-total")).toHaveText("$500.00");
  await expect(value("collected")).toHaveText("$2,000.00");
  await expect(page.getByTestId("chart-collected").locator("svg").first()).toBeVisible();
  await expect(page.getByTestId("chart-costs").locator("svg").first()).toBeVisible();
  await expect(value("profit").getByRole("progressbar", { name: "Lee kitchen" })).toHaveAttribute("aria-valuenow", "25");
  await fits(page);

  await enter(page, people.accounting);
  await expect(shortcuts(page)).toHaveText([s.clock, s.payment, s.expense]);
  await page.goto("/dashboard");
  await expect(value("receivable")).toHaveText("$2,000.00");
  await expect(page.getByTestId("chart-collected")).toBeVisible();
  await expect(value("profit-total")).toHaveCount(0);
  await expect(value("profit")).toHaveCount(0);
  await expect(value("costs").getByRole("listitem", { name: "Lee kitchen" })).toBeVisible();

  await enter(page, people.pm);
  await expect(shortcuts(page)).toHaveText([s.clock, s.expense, s.photo]);
  await expect(page.locator("main")).not.toContainText("$10,000.00");
  await page.goto("/dashboard");
  await expect(page.getByTestId("chart-costs")).toBeVisible();
  await expect(page.getByTestId("chart-collected")).toHaveCount(0);
  for (const key of ["receivable", "sold-month", "collected", "profit-total", "profit"]) await expect(value(key)).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("$10,000.00");
  await fits(page);

  await enter(page, people.field);
  await expect(shortcuts(page)).toHaveText([s.clock, s.photo]);
  await expect(page.getByRole("button", { name: en.time.clockOut, exact: true })).toBeVisible();
  await expect(page.getByTestId("dashboard-my-today")).toContainText("Sand the floor");
  for (const id of ["dashboard-alerts", "home-bills-due", "home-on-clock"]) await expect(page.getByTestId(id)).toHaveCount(0);
  await expect(page.getByRole("link", { name: en.dashboard.title })).toHaveCount(0);
  expect(await page.locator("body").innerText()).not.toContain("$");
  await fits(page);
  expect((await page.goto("/dashboard"))!.status()).toBe(404);
});

test("a new company sees friendly empty states", async ({ page }) => {
  const owner = track(await createTestUserWithOrg({ orgName: "Empty Co" }));
  await enter(page, owner, "Empty Co");
  await expect(page.getByTestId("home-empty").getByRole("link", { name: h.empty.action })).toBeVisible();
  await expect(page.getByTestId("home-tasks")).toContainText(h.today.noTasks);
  await page.goto("/dashboard");
  await expect(page.getByTestId("chart-collected")).toContainText(en.dashboard.charts.noCollected);
  await expect(page.getByTestId("dashboard-profit")).toContainText(en.dashboard.noActiveJobs);
  await expect(page.getByTestId("dashboard-receivable")).toHaveText("$0.00");
  await fits(page);
});

test("screenshots of home and dashboard with sample data", async ({ page }) => {
  test.setTimeout(240_000);
  const people = await company(track);
  const org = people.owner.orgId;
  const client = db();
  await ok(client.from("profiles").update({ full_name: "Joao Skyrise" }).eq("id", people.owner.id));
  await ok(client.from("organizations").update({ name: "Skyrise Construction" }).eq("id", org));
  // Two more jobs under way, and money received in earlier months.
  const jobs = [people.jobId];
  for (const [index, [name, planned, spent]] of ([["Garage epoxy coating", 380_000, 290_000], ["Warehouse polished concrete", 1_500_000, 1_720_000]] as const).entries()) {
    const jobId = await row(
      client.from("jobs").insert({ organization_id: org, customer_id: people.customer, name, status: "in_progress", deposit_bp: 5000 }).select("id").single(),
    );
    jobs.push(jobId);
    const estimate = await row(client.from("estimates").insert({ organization_id: org, job_id: jobId, number: `EST-${index + 2}` }).select("id").single());
    const budget = await row(
      client.from("budgets").insert({ organization_id: org, job_id: jobId, estimate_id: estimate, contract_total_cents: planned * 2 }).select("id").single(),
    );
    await ok(
      client.from("budget_lines").insert({ organization_id: org, budget_id: budget, cost_type: "material", description: "Floor", qty: 1, unit: "each", cost_cents: planned, price_cents: planned * 2 }),
    );
    await ok(client.from("job_expenses").insert({ organization_id: org, job_id: jobId, spent_on: plus(0), cost_type: "material", description: "Resin", amount_cents: spent }));
  }
  const history = [[150, 450_000, 1], [120, 720_000, 2], [90, 610_000, 2], [60, 980_000, 2], [32, 840_000, 1], [10, 260_000, 0]] as const;
  for (const [index, [daysAgo, cents, job]] of history.entries()) {
    const invoice = await row(
      client.from("invoices")
        .insert({ organization_id: org, job_id: jobs[job], number: `INV-${index + 2}`, kind: "deposit", issue_date: plus(-daysAgo), due_date: plus(-daysAgo), subtotal_cents: cents, total_cents: cents })
        .select("id").single(),
    );
    await ok(client.from("invoices").update({ status: "sent" }).eq("id", invoice));
    await ok(client.from("payments").insert({ organization_id: org, invoice_id: invoice, amount_cents: cents, method: "check", paid_on: plus(-daysAgo) }));
  }

  await enter(page, people.owner, "Skyrise Construction");
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    for (const [name, path, ready] of [["home", "/", "home-tasks"], ["dashboard", "/dashboard", "chart-costs"]] as const) {
      await page.goto(path);
      await expect(page.getByTestId(ready)).toBeVisible();
      if (name === "dashboard") await expect(page.getByTestId("chart-costs").locator(".recharts-bar-rectangle").first()).toBeVisible();
      await page.addStyleTag({ content: "nextjs-portal { display: none }" });
      await fits(page);
      // A tall window, so the phone's bottom bar stays at the bottom of the picture.
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: `test-results/${name}-${width}.png` });
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    }
  }
});
