import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import { todayIn } from "../../src/lib/proposals/rules";
import { addToOrg, createTestUser, createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const s = en.time;
const today = todayIn("America/New_York", new Date());
const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

test("the field worker clocks in and out and the office reviews the hours", async ({ page, browser, baseURL }) => {
  expect(page.viewportSize()!.width).toBe(390);
  const owner = track(await createTestUserWithOrg({ orgName: "Clock Co" }));
  const pm = track(await createTestUser());
  const field = track(await createTestUser());
  const org = owner.orgId;
  await addToOrg(pm.id, org, "pm");
  await addToOrg(field.id, org, "field");
  const admin = db();
  expect((await admin.from("profiles").update({ full_name: "Fred Field" }).eq("id", field.id)).error).toBeNull();
  const customer = await admin.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann" }).select("id").single();
  for (const name of ["Lee kitchen", "Park bath"]) {
    expect((await admin.from("jobs").insert({ organization_id: org, customer_id: customer.data!.id, name, deposit_bp: 5000 })).error).toBeNull();
  }
  const entries = async () =>
    (await admin.from("time_entries").select("*").eq("organization_id", org).order("clock_in_at")).data!;

  // A phone that allows the location.
  const phone = await browser.newContext({
    baseURL, viewport: { width: 390, height: 844 }, geolocation: { latitude: 33.749, longitude: -84.388, accuracy: 10 }, permissions: ["geolocation"],
  });
  const located = await phone.newPage();
  await signIn(located, field.email, field.password);
  await expect(located.getByRole("heading", { name: "Clock Co" })).toBeVisible();
  await located.getByTestId("bottom-nav").getByRole("link", { name: s.title }).click();
  await located.getByLabel(s.job).selectOption({ label: "Lee kitchen" });
  const clockIn = located.getByRole("button", { name: s.clockIn, exact: true });
  expect((await clockIn.boundingBox())!.height).toBeGreaterThanOrEqual(96);
  await fits(located);
  await clockIn.click();
  await expect(located.getByText(/On the clock since \d{2}:\d{2} [AP]M/)).toBeVisible();
  await expect(located.getByTestId("no-location")).toHaveCount(0);
  await expect(located.locator("main")).not.toContainText("$");
  await fits(located);
  await located.getByRole("button", { name: s.clockOut, exact: true }).click();
  await expect(clockIn).toBeVisible();
  await expect(located.getByRole("link", { name: s.report })).toHaveCount(0);
  await phone.close();

  // A phone without the permission: the last job is already chosen, one tap records.
  await signIn(page, field.email, field.password);
  await expect(page.getByRole("heading", { name: "Clock Co" })).toBeVisible();
  await page.goto("/time");
  await expect(page.getByLabel(s.job).locator("option:checked")).toHaveText("Lee kitchen");
  await page.getByRole("button", { name: s.clockIn, exact: true }).click();
  await expect(page.getByText(/On the clock since/)).toBeVisible();
  await expect(page.getByTestId("no-location")).toBeVisible();
  await page.getByRole("button", { name: s.clockOut, exact: true }).click();
  await expect(page.getByRole("button", { name: s.clockIn, exact: true })).toBeVisible();
  await expect(page.getByTestId("no-location")).toBeVisible();

  const [first, second] = await entries();
  expect([first.in_location_status, Number(first.in_lat), Number(first.in_lng), first.out_location_status]).toEqual(["ok", 33.749, -84.388, "ok"]);
  expect([second.in_location_status === "ok", second.in_lat, second.clock_out_at === null]).toEqual([false, null, false]);

  // The report is not for the field.
  expect((await page.goto("/time/report"))!.status()).toBe(404);
  expect((await page.request.get("/api/time/report.csv")).status()).toBe(404);

  await page.context().clearCookies();
  await signIn(page, pm.email, pm.password);
  await expect(page.getByRole("heading", { name: "Clock Co" })).toBeVisible();
  await page.goto("/time");
  await page.getByRole("link", { name: s.report }).click();
  const row = page.getByTestId("summary").getByRole("listitem", { name: "Fred Field — Lee kitchen" });
  await expect(row).toContainText("0.0");
  await expect(row.getByTestId("days")).toHaveText("1");
  const list = page.getByTestId("entries").getByRole("listitem");
  await expect(list).toHaveCount(2);
  await expect(list.getByRole("link", { name: s.viewOnMap }).first()).toHaveAttribute("href", "https://www.google.com/maps?q=33.749,-84.388");
  await expect(list.getByText(s.noLocation).first()).toBeVisible();
  await fits(page);

  // A correction needs a reason.
  await page.goto(`/time/report?start=${yesterday}&end=${today}`);
  const edited = list.filter({ has: page.getByRole("link", { name: s.viewOnMap }) });
  await edited.getByText(s.correct, { exact: true }).click();
  await edited.getByLabel(s.clockInAt).fill(`${yesterday}T08:00`);
  await edited.getByLabel(s.clockOutAt).fill(`${yesterday}T16:30`);
  await edited.getByRole("button", { name: s.save }).click();
  await expect(edited.getByRole("alert")).toHaveText(s.errors.reasonRequired);
  expect((await entries()).every((e) => e.edited_at === null)).toBe(true);
  await edited.getByLabel(s.reason).fill("Forgot to clock in");
  await edited.getByRole("button", { name: s.save }).click();
  await expect(edited.getByTestId("correction")).toContainText("Forgot to clock in");
  await expect(row).toContainText("8.5");
  await expect(row.getByTestId("days")).toHaveText("2");
  await fits(page);

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: s.csv }).click();
  const csv = await readFile((await (await download).path())!, "utf8");
  expect(csv.split("\r\n")[0]).toBe("name,job,hours,days");
  expect(csv).toMatch(/Fred Field,Lee kitchen,8\.5\d,2/);
});
