import { expect, test } from "@playwright/test";
import en from "../../messages/en.json";
import { addToOrg, createTestUser, createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";
import { logoPng } from "../../src/lib/pdf/sample-data";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const s = en.settings;

test("an owner saves sales tax, deposit and logo", async ({ page }) => {
  const owner = track(await createTestUserWithOrg());
  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  await page.goto("/settings");

  await page.getByLabel(s.salesTaxEnabled).check();
  await page.getByLabel(s.salesTaxPercent).fill("7");
  await page.getByLabel(s.depositPercent).fill("40");
  await page.getByRole("button", { name: s.save, exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(s.saved);

  const org = () =>
    db().from("organizations").select("sales_tax_enabled, sales_tax_bp, default_deposit_bp, logo_path").eq("id", owner.orgId).single();
  expect((await org()).data).toMatchObject({ sales_tax_enabled: true, sales_tax_bp: 700, default_deposit_bp: 4000 });
  await page.reload();
  await expect(page.getByLabel(s.salesTaxPercent)).toHaveValue("7");

  await page.getByLabel(s.logoFile).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from(logoPng) });
  await page.getByRole("button", { name: s.uploadLogo }).click();
  await expect(page.getByRole("img", { name: s.logo })).toBeVisible();
  expect((await org()).data!.logo_path).toMatch(new RegExp(`^${owner.orgId}/`));
  // The signed URL really serves the file.
  const src = await page.getByRole("img", { name: s.logo }).getAttribute("src");
  expect((await page.request.get(src!)).status()).toBe(200);
});

test("an owner adds a partner, who must replace the temporary password", async ({ page, browser }) => {
  const owner = track(await createTestUserWithOrg({ orgName: "Partner Co" }));
  const email = `e2e-partner-${Date.now()}@example.com`;
  cleanups.push(async () => {
    const { data } = await db().auth.admin.listUsers({ perPage: 1000 });
    const partner = data.users.find((u) => u.email === email);
    if (partner) await db().auth.admin.deleteUser(partner.id);
  });
  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: "Partner Co" })).toBeVisible();
  await page.goto("/settings");
  await page.getByRole("link", { name: s.members }).click();

  await page.getByLabel(s.fullName).fill("Sam Partner");
  await page.getByLabel(s.email).fill(email);
  await page.getByLabel(s.newMemberRole).selectOption("admin");
  await page.getByRole("button", { name: s.addMember }).click();
  const temp = await page.getByTestId("temp-password").innerText();
  expect(temp).toHaveLength(12);
  await expect(page.getByRole("listitem").filter({ hasText: "Sam Partner" })).toContainText(email);

  const partnerContext = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 390, height: 844 } });
  const partnerPage = await partnerContext.newPage();
  await signIn(partnerPage, email, temp);
  await expect(partnerPage).toHaveURL(/\/change-password$/);
  await partnerPage.locator('input[name="password"]').fill(`${temp}-own`);
  await partnerPage.locator('input[name="confirm"]').fill(`${temp}-own`);
  await partnerPage.getByRole("button", { name: en.auth.savePassword }).click();
  await expect(partnerPage.getByRole("heading", { name: "Partner Co" })).toBeVisible();

  // Forgotten password: the owner resets it and the change is forced again.
  const row = page.getByRole("listitem").filter({ hasText: "Sam Partner" });
  await row.getByRole("button", { name: s.resetPassword }).click();
  const reset = await row.getByTestId("temp-password").innerText();
  expect(reset).not.toBe(temp);
  await partnerContext.clearCookies();
  await signIn(partnerPage, email, reset);
  await expect(partnerPage).toHaveURL(/\/change-password$/);
  await partnerContext.close();
});

test("a project manager cannot see the members screen or edit the company", async ({ page }) => {
  const pm = track(await createTestUser());
  const owner = track(await createTestUserWithOrg({ orgName: "Closed Co" }));
  await addToOrg(pm.id, owner.orgId, "pm");
  await signIn(page, pm.email, pm.password);
  await expect(page.getByRole("heading", { name: "Closed Co" })).toBeVisible();

  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: s.title })).toBeVisible();
  await expect(page.getByRole("link", { name: s.members })).toHaveCount(0);
  await expect(page.getByRole("button", { name: s.save, exact: true })).toHaveCount(0);

  await page.goto("/settings/members");
  await expect(page).toHaveURL(/\/settings$/);
});

test("demoting the last owner shows an error", async ({ page }) => {
  const owner = track(await createTestUserWithOrg());
  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  await page.goto("/settings/members");

  const row = page.getByRole("listitem").filter({ hasText: owner.email });
  await row.getByLabel(s.role).selectOption("admin");
  await row.getByRole("button", { name: s.changeRole }).click();
  await expect(page.getByText(s.errors.lastOwner)).toBeVisible();
  const { data } = await db().from("memberships").select("role").eq("user_id", owner.id).single();
  expect(data!.role).toBe("owner");
});

test("navigation is a bottom bar on phones and a sidebar on desktop, without sideways scroll", async ({ page }) => {
  const owner = track(await createTestUserWithOrg());
  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: "E2E Co" })).toBeVisible();

  const bottom = page.getByTestId("bottom-nav");
  const side = page.getByTestId("sidebar");
  await expect(bottom).toBeVisible();
  await expect(side).toBeHidden();
  for (const [label, path] of [
    [en.jobs.title, "/jobs"], [en.contacts.title, "/contacts"], [en.catalog.title, "/catalog"], [en.settings.title, "/settings"],
  ]) {
    await bottom.getByRole("link", { name: label }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole("heading", { name: label, level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
  await page.goto("/settings/members");
  await expect(page.getByRole("heading", { name: s.members, level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(side).toBeVisible();
  await expect(bottom).toBeHidden();
});
