import { readFile } from "node:fs/promises";
import { type Browser, expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import ptBR from "../../messages/pt-BR.json";
import type { Database } from "../../src/lib/supabase/database.types";
import { addToOrg, createTestUser, createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const p = ptBR.proposals;
const c = en.documents.public;
const PHONE = { width: 390, height: 844 };

/** A Portuguese-speaking partner with a job whose estimate is ready: $1,102.50 material + $600.00 labor. */
async function enter(page: Page) {
  const owner = track(await createTestUserWithOrg({ locale: "pt-BR" }));
  const client = db();
  const org = owner.orgId;
  const insert = async (query: PromiseLike<{ data: { id: string } | null; error: { message: string } | null }>) => {
    const { data, error } = await query;
    expect(error).toBeNull();
    return data!;
  };
  expect((await client.from("organizations").update({ proposal_terms: "Payment due on receipt." }).eq("id", org)).error).toBeNull();
  const customer = await insert(client.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann Customer" }).select("id").single());
  const job = await insert(
    client.from("jobs").insert({ organization_id: org, customer_id: customer.id, name: "Lee living room", deposit_bp: 5000 }).select("id").single(),
  );
  const estimate = await insert(
    // the number comes from the database
    client.from("estimates").insert({ organization_id: org, job_id: job.id } as Database["public"]["Tables"]["estimates"]["Insert"]).select("id").single(),
  );
  const area = await insert(
    client.from("estimate_areas").insert({ organization_id: org, estimate_id: estimate.id, name: "Living Room", sqft: 300, waste_bp: 500 }).select("id").single(),
  );
  const line = { organization_id: org, estimate_id: estimate.id, area_id: area.id, unit: "sqft" as const, markup_bp: 10000, taxable: false };
  expect(
    (
      await client.from("estimate_lines").insert([
        { ...line, cost_type: "material", description: "Oak flooring", qty_mode: "area_with_waste", qty: 315, unit_cost_cents: 175, unit_price_cents: 350, cost_cents: 55125, price_cents: 110250, sort_order: 0 },
        { ...line, cost_type: "labor", description: "Installation", qty_mode: "area", qty: 300, unit_cost_cents: 100, unit_price_cents: 200, cost_cents: 30000, price_cents: 60000, sort_order: 1 },
      ])
    ).error,
  ).toBeNull();
  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  await page.goto(`/jobs/${job.id}/proposal`);
  return { ...owner, jobId: job.id, estimateId: estimate.id, customerId: customer.id };
}

async function generate(page: Page, button: string, previous = "") {
  await page.getByRole("button", { name: button }).click();
  const field = page.getByLabel(p.link, { exact: true });
  await expect(field).toHaveValue(/\/p\/[A-Za-z0-9_-]{43}$/);
  if (previous) await expect(field).not.toHaveValue(previous);
  return field.inputValue();
}

/** Someone with the link and nothing else, on a phone. */
async function visit(browser: Browser, url: string) {
  const context = await browser.newContext({ viewport: PHONE, hasTouch: true });
  cleanups.unshift(() => context.close());
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

async function fill(page: Page, name: string) {
  await page.getByLabel(c.fullName).first().fill(name);
  await page.getByRole("checkbox").check();
}

async function draw(page: Page) {
  const canvas = page.locator("canvas");
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 100);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + 30 + i * 30, box.y + 100 + (i % 2 ? -50 : 20), { steps: 4 });
  await page.mouse.up();
}

const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

async function expectPdf(page: Page, url: string) {
  const response = await page.request.get(url);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("application/pdf");
  expect((await response.body()).subarray(0, 4).toString()).toBe("%PDF");
}

test("proposal language defaults to org document language, and the client signs it on a phone", async ({ page, browser }) => {
  const owner = await enter(page);
  const url = await generate(page, p.generate);
  await expect(page.getByText(p.statuses.open)).toBeVisible();
  await expect(page.getByText(p.languages.en)).toBeVisible();
  await fits(page);

  // What was sent stays as sent.
  expect((await db().from("contacts").update({ name: "Changed Later" }).eq("id", owner.customerId)).error).toBeNull();
  expect((await db().from("organizations").update({ proposal_terms: "New terms" }).eq("id", owner.orgId)).error).toBeNull();

  const client = await visit(browser, url);
  await expect(client.getByRole("main")).toHaveAttribute("lang", "en");
  await expect(client.getByRole("heading", { level: 1 })).toHaveText(/^Proposal PRO-\d+$/);
  await expect(client.getByText("Ann Customer")).toBeVisible();
  await expect(client.getByText("Payment due on receipt.")).toBeVisible();
  await expect(client.getByRole("listitem", { name: "Oak flooring" })).toContainText("315 sq ft × $3.50");
  await expect(client.getByRole("listitem", { name: "Oak flooring" })).toContainText("$1,102.50");
  await expect(client.getByRole("listitem", { name: "Installation" })).toContainText("300 sq ft × $2.00");
  await expect(client.getByTestId("proposal-total")).toHaveText("$1,702.50");
  await expect(client.getByText("$851.25")).toBeVisible();
  await expect(client.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  // Nothing internal reaches the visitor: no cost, markup or database id.
  const source = await client.content();
  for (const secret of ["$1.75", "$551.25", "markup", "unit_cost", "costCents", owner.orgId, owner.jobId, owner.estimateId, owner.customerId]) {
    expect(source).not.toContain(secret);
  }
  await fits(client);
  await client.screenshot({ path: "test-results/proposal-390.png", fullPage: true });
  await expectPdf(client, `${url}/pdf`);

  // The same link open twice, as after a second tap or a forwarded message.
  const second = await visit(browser, url);

  await fill(client, "Ann Customer");
  await client.getByRole("button", { name: c.accept }).click();
  await expect(client.getByRole("alert").filter({ hasText: c.errors.signatureRequired })).toBeVisible();
  await draw(client);
  await client.getByRole("button", { name: c.accept }).click();
  await expect(client.getByText(c.thanksTitle)).toBeVisible();
  await fits(client);

  await fill(second, "Ann Again");
  await draw(second);
  await second.getByRole("button", { name: c.accept }).click();
  await expect(second.getByRole("alert").filter({ hasText: c.errors.alreadyAccepted })).toBeVisible();

  const data = db();
  expect((await data.from("budgets").select("contract_total_cents").eq("job_id", owner.jobId)).data).toEqual([{ contract_total_cents: 170250 }]);
  expect((await data.from("invoices").select("kind, status, total_cents").eq("job_id", owner.jobId)).data).toEqual([
    { kind: "deposit", status: "draft", total_cents: 85125 },
  ]);
  const signatures = (await data.from("signatures").select("signer_name, signature_path, user_agent").eq("organization_id", owner.orgId)).data!;
  expect(signatures).toHaveLength(1);
  expect(signatures[0].signer_name).toBe("Ann Customer");
  expect(signatures[0].user_agent).toBeTruthy();
  expect((await data.storage.from("signatures").list(`${owner.orgId}/${owner.jobId}`)).data).toHaveLength(1);
  const proposal = (await data.from("proposals").select("id, number, signed_pdf_path").eq("job_id", owner.jobId).single()).data!;
  expect(proposal.signed_pdf_path).toBe(`${owner.orgId}/${owner.jobId}/proposal-${proposal.number}.pdf`);

  await client.reload();
  await expect(client.getByText(c.acceptedTitle)).toBeVisible();
  await expect(client.getByRole("button", { name: c.accept })).toHaveCount(0);
  await expectPdf(client, `${url}/pdf`);

  await page.goto(`/jobs/${owner.jobId}`);
  await expect(page.getByLabel(ptBR.jobs.status, { exact: true })).toHaveValue("sold");
  await page.goto(`/jobs/${owner.jobId}/proposal`);
  await expect(page.getByText(p.statuses.accepted)).toBeVisible();
  await expect(page.getByRole("button", { name: p.newLink })).toHaveCount(0);
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: p.downloadSigned }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`Proposal-${proposal.number}.pdf`);
  expect((await readFile(await file.path())).subarray(0, 4).toString()).toBe("%PDF");

  // Without a session, or from another company, the app download gives nothing.
  const appPdf = `/api/documents/proposal/${proposal.id}/pdf`;
  const anonymous = await client.request.get(new URL(appPdf, url).href);
  expect(anonymous.headers()["content-type"]).not.toBe("application/pdf");
  const other = track(await createTestUserWithOrg({ orgName: "Other Co" }));
  const stranger = await visit(browser, new URL("/login", url).href);
  await signIn(stranger, other.email, other.password);
  await expect(stranger.getByRole("heading", { name: "Other Co" })).toBeVisible();
  expect((await stranger.request.get(new URL(appPdf, url).href)).status()).toBe(404);
});

test("a new link replaces the old one, a revoked link dies, and the client can decline", async ({ page, browser }) => {
  const owner = await enter(page);
  const first = await generate(page, p.generate);
  const second = await generate(page, p.newLink, first);

  const client = await visit(browser, first);
  await expect(client.getByText(c.invalidTitle)).toBeVisible();
  await expect(client.getByText("Oak flooring")).toHaveCount(0);
  expect((await client.request.get(`${first}/pdf`)).status()).toBe(404);

  await client.goto(second);
  await expect(client.getByTestId("proposal-total")).toHaveText("$1,702.50");
  // The list refreshes just after the new address shows.
  await expect(page.getByText(p.statuses.revoked)).toHaveCount(1);
  await page.getByRole("button", { name: p.revoke }).click();
  await expect(page.getByText(p.statuses.revoked)).toHaveCount(2);
  // Signing a page that was open before the link was revoked changes nothing.
  await fill(client, "Ann Customer");
  await draw(client);
  await client.getByRole("button", { name: c.accept }).click();
  await expect(client.getByRole("alert").filter({ hasText: c.errors.invalidLink })).toBeVisible();
  await client.reload();
  await expect(client.getByText(c.invalidTitle)).toBeVisible();
  expect((await db().from("budgets").select("id").eq("job_id", owner.jobId)).data).toEqual([]);

  const third = await generate(page, p.newLink, second);
  await client.goto(third);
  await client.getByText(c.declineTitle, { exact: true }).click();
  const form = client.locator("details");
  await form.getByLabel(c.fullName).fill("Ann Customer");
  await form.getByLabel(c.reason).fill("Too expensive");
  await form.getByRole("button", { name: c.decline }).click();
  await expect(client.getByText(c.declinedTitle)).toBeVisible();
  await client.reload();
  await expect(client.getByText(c.declinedTitle)).toBeVisible();
  await expect(client.getByRole("button", { name: c.accept })).toHaveCount(0);

  await page.reload();
  await expect(page.getByText(p.reason.replace("{reason}", "Too expensive"))).toBeVisible();

  // A field user sees the proposals but cannot send them.
  const worker = track(await createTestUser());
  await addToOrg(worker.id, owner.orgId, "field");
  const field = await visit(browser, new URL("/login", third).href);
  await signIn(field, worker.email, worker.password);
  await expect(field.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  await field.goto(new URL(`/jobs/${owner.jobId}/proposal`, third).href);
  await expect(field.getByRole("listitem").first()).toBeVisible();
  await expect(field.getByRole("button", { name: en.proposals.newLink })).toHaveCount(0);
});
