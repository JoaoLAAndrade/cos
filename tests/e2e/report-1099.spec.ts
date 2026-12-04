import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import { addToOrg, createTestUser, createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  // Newest first: members leave before the owner removes the company.
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const n = en.reports.nec;
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

async function row(query: PromiseLike<{ data: { id: string } | null; error: { message: string } | null }>) {
  const { data, error } = await query;
  expect(error).toBeNull();
  return data!.id;
}

/** Two subs paid in 2026: one by check and card, one whose W-9 was refused after the payment. */
async function company() {
  const owner = track(await createTestUserWithOrg({ orgName: "Tax Co" }));
  const client = db();
  const org = owner.orgId;
  const customer = await row(client.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann" }).select("id").single());
  const jobId = await row(client.from("jobs").insert({ organization_id: org, customer_id: customer, name: "Lee floors", deposit_bp: 5000 }).select("id").single());

  async function paidSub(name: string, payments: { amount_cents: number; method: "check" | "card"; paid_on: string }[]) {
    const subId = await row(
      client.from("contacts").insert({ organization_id: org, type: "sub", name, address_line1: "1 Peach St", city: "Marietta", state: "GA", zip: "30060" }).select("id").single(),
    );
    const paper = { organization_id: org, contact_id: subId, received_on: "2026-01-02", status: "accepted" as const };
    const w9 = await row(
      client.from("contact_compliance_documents")
        .insert({ ...paper, kind: "w9", storage_path: `${org}/${subId}/${randomUUID()}.pdf`, legal_name: `${name} LLC`, tax_classification: "llc_p", tin_type: "ein", tin_last4: "0042" })
        .select("id").single(),
    );
    await row(
      client.from("contact_compliance_documents")
        .insert({ ...paper, kind: "coi", storage_path: `${org}/${subId}/${randomUUID()}.pdf`, coverage: "general_liability", expires_on: "2027-12-31" })
        .select("id").single(),
    );
    const amount = payments.reduce((sum, p) => sum + p.amount_cents, 0);
    const billId = await row(
      client.from("bills").insert({ organization_id: org, job_id: jobId, contact_id: subId, cost_type: "subcontractor", bill_date: "2026-01-05", amount_cents: amount }).select("id").single(),
    );
    expect((await client.from("bills").update({ status: "approved" }).eq("id", billId)).error).toBeNull();
    for (const payment of payments) {
      await row(client.from("bill_payments").insert({ organization_id: org, bill_id: billId, ...payment }).select("id").single());
    }
    return w9;
  }

  await paidSub("Floor Guys", [
    { amount_cents: 250000, method: "check", paid_on: "2026-02-10" },
    { amount_cents: 99900, method: "card", paid_on: "2026-02-11" },
  ]);
  const refused = await paidSub("Tile Joe", [{ amount_cents: 50000, method: "check", paid_on: "2026-03-01" }]);
  expect((await client.from("contact_compliance_documents").update({ status: "rejected" }).eq("id", refused)).error).toBeNull();
  return { orgId: org };
}

async function enterAs(page: Page, orgId: string, role: "pm" | "accounting") {
  const user = track(await createTestUser());
  await addToOrg(user.id, orgId, role);
  await page.context().clearCookies();
  await signIn(page, user.email, user.password);
  await expect(page.getByRole("heading", { name: "Tax Co" })).toBeVisible();
}

test("accounting reads the 1099 report of 2026 and downloads it; the project manager cannot", async ({ page }) => {
  expect(page.viewportSize()!.width).toBe(390);
  const { orgId } = await company();

  await enterAs(page, orgId, "accounting");
  // The phone bar is full: reports are reached through the bills screen.
  await page.getByTestId("bottom-nav").getByRole("link", { name: en.bills.title, exact: true }).click();
  await page.getByRole("link", { name: en.reports.title, exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: n.title })).toBeVisible();
  await page.getByLabel(n.year).fill("2026");
  await page.getByRole("button", { name: n.show }).click();
  await expect(page).toHaveURL(/year=2026/);
  await expect(page.getByText(n.threshold.replace("{year}", "2026").replace("{amount}", "$2,000.00"))).toBeVisible();

  const list = page.getByTestId("report-1099");
  await expect(list.getByRole("listitem")).toHaveCount(2);
  const floor = list.getByRole("listitem", { name: "Floor Guys LLC" });
  await expect(floor).toContainText("$2,500.00");
  await expect(floor).toContainText("EIN XX-XXX0042");
  await expect(floor).toContainText(n.needs);
  await expect(floor).toContainText("1 Peach St, Marietta, GA 30060");
  const tile = list.getByRole("listitem", { name: "Tile Joe" });
  await expect(tile).toContainText("$500.00");
  await expect(tile).toContainText(n.below);
  await expect(tile).toContainText(n.missingW9);
  await fits(page);

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: n.csv }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("1099-nec-2026.csv");
  const csv = readFileSync(await file.path(), "utf8");
  expect(csv).toContain("Floor Guys LLC");
  expect(csv).toContain(",EIN,XX-XXX0042,llc_p,2500.00,yes,no,no");
  expect(csv).toContain(",500.00,no,no,yes");

  await page.goto("/reports/1099?year=2025");
  await expect(page.getByText(n.none)).toBeVisible();

  await enterAs(page, orgId, "pm");
  await expect(page.getByRole("link", { name: en.reports.title, exact: true })).toHaveCount(0);
  expect((await page.goto("/reports/1099?year=2026"))!.status()).toBe(404);
  expect((await page.request.get("/api/reports/1099.csv?year=2026")).status()).toBe(404);
});
