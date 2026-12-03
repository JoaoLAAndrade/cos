import { expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import { todayIn } from "../../src/lib/proposals/rules";
import { addToOrg, createTestUser, createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const s = en.schedule;
const today = todayIn("America/New_York", new Date());
const fromToday = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

async function addTask(page: Page, task: { title: string; start: string; due: string; assignee: string }) {
  const form = page.locator("section").filter({ hasText: s.new });
  if (!(await form.getByLabel(s.taskTitle).isVisible())) await form.getByText(s.new, { exact: true }).click();
  await form.getByLabel(s.taskTitle).fill(task.title);
  await form.getByLabel(s.start).fill(task.start);
  await form.getByLabel(s.due).fill(task.due);
  await form.getByLabel(s.assignee).selectOption({ label: task.assignee });
  await form.getByRole("button", { name: s.add }).click();
  await expect(page.getByRole("listitem", { name: task.title })).toBeVisible();
}

test("a project manager plans tasks and the field worker finishes theirs", async ({ page }) => {
  expect(page.viewportSize()!.width).toBe(390);
  const owner = track(await createTestUserWithOrg({ orgName: "Plan Co" }));
  const pm = track(await createTestUser());
  const field = track(await createTestUser());
  const org = owner.orgId;
  await addToOrg(pm.id, org, "pm");
  await addToOrg(field.id, org, "field");
  const admin = db();
  expect((await admin.from("profiles").update({ full_name: "Fred Field" }).eq("id", field.id)).error).toBeNull();
  const customer = await admin.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann" }).select("id").single();
  expect((await admin.from("contacts").insert({ organization_id: org, type: "sub", name: "Sam Tile" })).error).toBeNull();
  const job = await admin.from("jobs").insert({ organization_id: org, customer_id: customer.data!.id, name: "Lee kitchen", deposit_bp: 5000 }).select("id").single();
  expect(job.error).toBeNull();
  const schedule = `/jobs/${job.data!.id}/schedule`;

  await signIn(page, pm.email, pm.password);
  await expect(page.getByRole("heading", { name: "Plan Co" })).toBeVisible();
  await page.goto(`/jobs/${job.data!.id}`);
  await page.getByRole("link", { name: en.jobs.tabs.schedule }).click();
  await expect(page.getByText(s.none)).toBeVisible();

  // Added out of order: the list follows the dates.
  await addTask(page, { title: "Install cabinets", start: today, due: fromToday(2), assignee: "Fred Field" });
  await addTask(page, { title: "Order tile", start: fromToday(-5), due: fromToday(-1), assignee: `Sam Tile (${s.sub})` });
  const tasks = page.getByTestId("task-list").getByRole("listitem");
  await expect(tasks).toHaveCount(2);
  await expect(tasks.nth(0)).toHaveAccessibleName("Order tile");
  await expect(tasks.nth(1)).toHaveAccessibleName("Install cabinets");
  await expect(tasks.getByTestId("task-bar")).toHaveCount(2);
  await expect(tasks.nth(0).getByText(s.overdue, { exact: true })).toBeVisible();
  await expect(tasks.nth(1).getByText(s.overdue, { exact: true })).toHaveCount(0);
  await fits(page);

  await page.context().clearCookies();
  await signIn(page, field.email, field.password);
  await expect(page.getByRole("heading", { name: "Plan Co" })).toBeVisible();
  await page.getByTestId("bottom-nav").getByRole("link", { name: en.myWeek.title }).click();
  const mine = page.getByRole("listitem", { name: "Install cabinets" });
  await expect(mine).toContainText("Lee kitchen");
  await expect(page.getByRole("listitem", { name: "Order tile" })).toHaveCount(0);
  await fits(page);
  await mine.getByRole("button", { name: s.markDone }).click();
  await expect(mine.getByTestId("task-status")).toHaveText(s.statuses.done);

  // The field worker reads the job schedule but does not plan it.
  await page.goto(schedule);
  await expect(page.getByRole("listitem", { name: "Order tile" })).toBeVisible();
  await expect(page.getByRole("button", { name: s.add })).toHaveCount(0);
  await expect(page.getByRole("listitem", { name: "Order tile" }).getByRole("button")).toHaveCount(0);

  await page.context().clearCookies();
  await signIn(page, pm.email, pm.password);
  await expect(page.getByRole("heading", { name: "Plan Co" })).toBeVisible();
  await page.goto(schedule);
  const done = page.getByRole("listitem", { name: "Install cabinets" });
  await expect(done.getByTestId("task-status")).toHaveText(s.statuses.done);

  await done.getByText(s.edit, { exact: true }).click();
  await done.getByLabel(s.taskTitle).fill("Install upper cabinets");
  await done.getByRole("button", { name: s.saveChanges }).click();
  const renamed = page.getByRole("listitem", { name: "Install upper cabinets" });
  await expect(renamed).toBeVisible();
  // The panel stays open after saving.
  await renamed.getByRole("button", { name: s.delete }).click();
  await expect(tasks).toHaveCount(1);
});
