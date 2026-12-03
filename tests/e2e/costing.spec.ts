import { expect, test } from "@playwright/test";
import ptBR from "../../messages/pt-BR.json";
import { createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const c = ptBR.costing;

test("an expense shows up as spent and as a difference", async ({ page }) => {
  const owner = track(await createTestUserWithOrg({ locale: "pt-BR" }));
  const admin = db();
  const org = owner.orgId;
  const customer = await admin.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann" }).select("id").single();
  const job = await admin.from("jobs").insert({ organization_id: org, customer_id: customer.data!.id, name: "Lee bath", deposit_bp: 5000 }).select("id").single();
  expect(job.error).toBeNull();
  const jobId = job.data!.id;

  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  await page.goto(`/jobs/${jobId}/costing`);
  await expect(page.getByText(c.notSold)).toBeVisible();
  await expect(page.getByTestId("costing-spent")).toHaveText("$0.00");

  const expense = await admin.from("job_expenses").insert({
    organization_id: org,
    job_id: jobId,
    spent_on: "2026-12-01",
    cost_type: "material",
    description: "Thinset and grout",
    amount_cents: 18437,
  });
  expect(expense.error).toBeNull();
  await page.reload();

  await expect(page.getByTestId("costing-sold")).toHaveText("$0.00");
  await expect(page.getByTestId("costing-planned")).toHaveText("$0.00");
  await expect(page.getByTestId("costing-spent")).toHaveText("$184.37");
  await expect(page.getByTestId("costing-received")).toHaveText("$0.00");
  await expect(page.getByTestId("costing-profit")).toHaveText("-$184.37");
  const row = page.getByRole("listitem", { name: ptBR.catalog.costTypes.material });
  await expect(row.getByTestId("row-actual")).toHaveText("$184.37");
  await expect(row.getByTestId("row-variance")).toHaveText("-$184.37");
  await expect(row.getByTestId("row-variance")).toHaveAttribute("data-over", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
