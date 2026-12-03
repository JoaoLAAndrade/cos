import { expect, test } from "@playwright/test";
import en from "../../messages/en.json";
import ptBR from "../../messages/pt-BR.json";
import { createTestUser, createTestUserWithOrg, signIn, type TestUser } from "./helpers";

const created: TestUser[] = [];
const track = <T extends TestUser>(user: T) => (created.push(user), user);

test.afterEach(async () => {
  for (const user of created.splice(0)) await user.cleanup();
});

test("signed-out visitor is sent from / to /login", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test("a member signs in and sees the app in the profile language", async ({ page }) => {
  const user = track(await createTestUserWithOrg({ orgName: "Floor Crew", locale: "pt-BR" }));
  await signIn(page, user.email, user.password);
  await expect(page.getByRole("heading", { name: "Floor Crew" })).toBeVisible();
  await expect(page.getByRole("button", { name: ptBR.auth.signOut })).toBeVisible();

  await page.getByRole("button", { name: ptBR.auth.signOut }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test("a user without a company creates one in onboarding and enters the app", async ({ page }) => {
  const user = track(await createTestUser());
  await signIn(page, user.email, user.password);
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.locator('input[name="name"]').fill("Test Co");
  await page.getByRole("button", { name: en.auth.createCompany }).click();
  await expect(page.getByRole("heading", { name: "Test Co" })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("a wrong password shows a translated error", async ({ page, context }) => {
  const user = track(await createTestUserWithOrg());
  await context.addCookies([{ name: "cos_locale", value: "pt-BR", url: "http://localhost:3100" }]);
  await signIn(page, user.email, "wrong-password");
  await expect(page.getByText(ptBR.auth.errors.invalidCredentials)).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("a temporary password must be changed before using the app", async ({ page }) => {
  const user = track(await createTestUserWithOrg({ mustChangePassword: true, orgName: "Temp Co" }));
  await signIn(page, user.email, user.password);
  await expect(page).toHaveURL(/\/change-password$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/change-password$/);

  await page.locator('input[name="password"]').fill(`${user.password}-new`);
  await page.locator('input[name="confirm"]').fill(`${user.password}-new`);
  await page.getByRole("button", { name: en.auth.savePassword }).click();
  await expect(page.getByRole("heading", { name: "Temp Co" })).toBeVisible();
});
