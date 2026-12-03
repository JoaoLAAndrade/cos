import { type Browser, expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import ptBR from "../../messages/pt-BR.json";
import { buildProposalSnapshot, canonicalHash } from "../../src/lib/documents/snapshot";
import type { Database, Json } from "../../src/lib/supabase/database.types";
import { generateToken, hashToken } from "../../src/lib/tokens";
import { addToOrg, createTestUser, createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const i = ptBR.invoices;
const s = ptBR.settings;
const d = en.documents;
const PHONE = { width: 390, height: 844 };

type Tables = Database["public"]["Tables"];

async function insert(query: PromiseLike<{ data: { id: string } | null; error: { message: string } | null }>) {
  const { data, error } = await query;
  expect(error).toBeNull();
  return data!;
}

/**
 * A Portuguese-speaking partner with a job sold through an accepted proposal:
 * contract of $1,605.00 ($105.00 of tax) and a 50% deposit invoice in draft.
 */
async function enter(page: Page) {
  const owner = track(await createTestUserWithOrg({ locale: "pt-BR" }));
  const client = db();
  const org = owner.orgId;
  const customer = await insert(client.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann Customer" }).select("id").single());
  const job = await insert(client.from("jobs").insert({ organization_id: org, customer_id: customer.id, name: "Lee living room", deposit_bp: 5000 }).select("id").single());
  const estimate = await insert(client.from("estimates").insert({ organization_id: org, job_id: job.id } as Tables["estimates"]["Insert"]).select("id").single());
  const money = { unit_cost_cents: 150000, markup_bp: 0, unit_price_cents: 150000, cost_cents: 150000, price_cents: 150000 };
  await insert(
    client.from("estimate_lines").insert({ organization_id: org, estimate_id: estimate.id, cost_type: "labor", description: "Floor installation", unit: "each", qty_mode: "manual", manual_qty: 1, qty: 1, taxable: true, ...money }).select("id").single(),
  );

  const number = await client.rpc("next_document_number", { p_org: org, p_kind: "proposal" });
  expect(number.error).toBeNull();
  const snapshot = buildProposalSnapshot({
    org: { name: "E2E Co", address: null, phone: null, license: null, logoPath: null },
    customer: { name: "Ann Customer", address: null, email: null, phone: null },
    job: { name: "Lee living room", address: null },
    estimate: { id: estimate.id, number: "EST", version: 1 },
    areas: [],
    lines: [{ areaId: null, description: "Floor installation", qty: 1, unit: "each", unitPriceCents: 150000, priceCents: 150000, costCents: 150000, taxable: true, sortOrder: 0 }],
    number: number.data!, language: "en", issuedOn: "2026-12-02", validDays: 30, taxBp: 700, depositBp: 5000, terms: null,
  });
  const token = generateToken();
  await insert(
    client.from("proposals").insert({
      organization_id: org, job_id: job.id, estimate_id: estimate.id, number: snapshot.number, language: "en",
      snapshot: snapshot as unknown as NonNullable<Json>, document_hash: canonicalHash(snapshot), public_token_hash: hashToken(token),
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    }).select("id").single(),
  );
  const accepted = await client.rpc("accept_proposal", {
    p_token_hash: hashToken(token), p_signer_name: "Ann Customer", p_signature_path: "e2e/none.png", p_ip: "203.0.113.7", p_user_agent: "e2e",
  });
  expect(accepted.error).toBeNull();
  expect(accepted.data).toMatchObject({ status: "accepted" });

  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  return { ...owner, jobId: job.id };
}

async function visit(browser: Browser, url: string) {
  const context = await browser.newContext({ viewport: PHONE });
  cleanups.unshift(() => context.close());
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

async function openInvoice(page: Page, jobId: string, kind: string) {
  await page.goto(`/jobs/${jobId}/invoices`);
  await page.getByRole("link").filter({ hasText: kind }).filter({ hasText: "INV-" }).first().click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
}

async function send(page: Page, button: string) {
  await page.getByRole("button", { name: button }).click();
  const field = page.getByLabel(i.link, { exact: true });
  await expect(field).toHaveValue(/\/i\/[A-Za-z0-9_-]{43}$/);
  return field.inputValue();
}

async function pay(page: Page, amount: string, method: string, reference = "") {
  await page.getByRole("button", { name: i.recordPayment }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(i.amount).fill(amount);
  await dialog.getByLabel(i.method).selectOption(method);
  await dialog.getByLabel(i.reference).fill(reference);
  await dialog.getByRole("button", { name: i.savePayment }).click();
  return dialog;
}

test("deposit paid in two parts, final invoice, refused amounts and the public link", async ({ page, browser }) => {
  const owner = await enter(page);

  await page.goto("/settings");
  await page.getByLabel(s.paymentInstructions).fill("Zelle: pay@example.com\nChecks payable to E2E Co");
  await page.getByRole("button", { name: s.save, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: s.saved })).toBeVisible();

  await openInvoice(page, owner.jobId, i.kinds.deposit);
  await expect(page.getByTestId("invoice-total")).toHaveText("$802.50");
  await page.getByText(i.editDates).click();
  await page.getByLabel(i.dueDate).fill("2099-12-31");
  await page.getByRole("button", { name: i.saveDates }).click();
  await expect(page.getByText("12/31/2099")).toBeVisible();

  const url = await send(page, i.send);
  await expect(page.getByTestId("invoice-status")).toHaveText(i.statuses.sent);
  await expect(page.getByText(i.editDates)).toHaveCount(0);
  await fits(page);
  const depositUrl = page.url();

  await pay(page, "300.00", "check", "Check #1042");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByTestId("invoice-status")).toHaveText(i.statuses.partially_paid);
  await expect(page.getByTestId("invoice-balance")).toHaveText("$502.50");
  await expect(page.getByText("Check #1042")).toBeVisible();

  const client = await visit(browser, url);
  await expect(client.getByRole("main")).toHaveAttribute("lang", "en");
  await expect(client.getByRole("heading", { level: 1 })).toHaveText(/^Deposit Invoice INV-\d+$/);
  await expect(client.getByTestId("invoice-total")).toHaveText("$802.50");
  await expect(client.getByTestId("invoice-paid")).toHaveText("$300.00");
  await expect(client.getByTestId("invoice-balance")).toHaveText("$502.50");
  await expect(client.getByText("Zelle: pay@example.com")).toBeVisible();
  await expect(client.getByRole("button")).toHaveCount(0);
  await expect(client.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  const source = await client.content();
  for (const secret of [owner.orgId, owner.jobId, "Check #1042", i.recordPayment]) expect(source).not.toContain(secret);
  await fits(client);
  const pdf = await client.request.get(`${url}/pdf`);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");

  await pay(page, "502.50", "zelle");
  await expect(page.getByTestId("invoice-status")).toHaveText(i.statuses.paid);
  await expect(page.getByRole("button", { name: i.recordPayment })).toHaveCount(0);
  await client.reload();
  await expect(client.getByText(d.publicInvoice.paidTitle)).toBeVisible();
  await expect(client.getByTestId("invoice-balance")).toHaveText("$0.00");

  // Final = contract minus deposit.
  await page.goto(`/jobs/${owner.jobId}/invoices`);
  await page.getByRole("button", { name: i.createFinal }).click();
  await expect(page.getByRole("heading", { name: i.kinds.final, exact: true })).toBeVisible();
  await expect(page.getByTestId("invoice-total")).toHaveText("$802.50");
  await expect(page.getByTestId("invoice-tax")).toHaveText("$52.50");
  await expect(page.getByText(/^Final payment - PRO-\d+$/)).toBeVisible();
  const finalUrl = await send(page, i.send);

  // More than the balance, zero and negative: all refused, nothing written.
  const dialog = await pay(page, "802.51", "cash");
  await expect(dialog.getByRole("alert")).toHaveText(i.errors.exceedsBalance);
  for (const amount of ["0", "-5"]) {
    await dialog.getByLabel(i.amount).fill(amount);
    await dialog.getByRole("button", { name: i.savePayment }).click();
    await expect(dialog.getByRole("alert")).toHaveText(i.errors.nonPositive);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("invoice-balance")).toHaveText("$802.50");
  const finalPage = await visit(browser, finalUrl);
  await expect(finalPage.getByTestId("invoice-balance")).toHaveText("$802.50");

  await page.goto(`/jobs/${owner.jobId}/invoices`);
  await page.getByRole("button", { name: i.createFinal }).click();
  await expect(page.getByRole("alert").filter({ hasText: i.errors.finalExists })).toBeVisible();
  await fits(page);

  // A voided final invoice loses its link and can be billed again.
  await openInvoice(page, owner.jobId, i.kinds.final);
  const voidedUrl = page.url();
  await page.getByRole("button", { name: i.void }).click();
  await expect(page.getByTestId("invoice-status")).toHaveText(i.statuses.void);
  await finalPage.reload();
  await expect(finalPage.getByText(d.public.invalidTitle)).toBeVisible();
  expect((await finalPage.request.get(`${finalUrl}/pdf`)).status()).toBe(404);
  await page.goto(`/jobs/${owner.jobId}/invoices`);
  await page.getByRole("button", { name: i.createFinal }).click();
  await expect(page.getByTestId("invoice-status")).toHaveText(i.statuses.draft);
  expect(page.url()).not.toBe(voidedUrl);

  // A wrong payment is deleted by the owner.
  await page.goto(depositUrl);
  await page.getByRole("listitem", { name: i.methods.zelle }).getByRole("button", { name: i.deletePayment }).click();
  await expect(page.getByTestId("invoice-status")).toHaveText(i.statuses.partially_paid);
  await expect(page.getByTestId("invoice-balance")).toHaveText("$502.50");
  await expect(page.getByRole("button", { name: i.void })).toHaveCount(0);

  const worker = track(await createTestUser());
  await addToOrg(worker.id, owner.orgId, "field");
  const field = await visit(browser, new URL("/login", depositUrl).href);
  await signIn(field, worker.email, worker.password);
  await expect(field.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  // The field has no invoices at all (role matrix).
  expect((await field.goto(depositUrl))!.status()).toBe(404);

  const other = track(await createTestUserWithOrg({ orgName: "Other Co" }));
  const stranger = await visit(browser, new URL("/login", depositUrl).href);
  await signIn(stranger, other.email, other.password);
  await expect(stranger.getByRole("heading", { name: "Other Co" })).toBeVisible();
  expect((await stranger.goto(depositUrl))!.status()).toBe(404);
});

test("revoked invoice link shows invalid", async ({ page, browser }) => {
  const owner = await enter(page);
  await openInvoice(page, owner.jobId, i.kinds.deposit);
  const url = await send(page, i.send);
  const client = await visit(browser, url);
  await expect(client.getByTestId("invoice-balance")).toHaveText("$802.50");

  await page.getByRole("button", { name: i.revoke }).click();
  await expect(page.getByRole("button", { name: i.revoke })).toHaveCount(0);
  await expect(page.getByLabel(i.link, { exact: true })).toHaveCount(0);
  await client.reload();
  await expect(client.getByText(d.public.invalidTitle)).toBeVisible();
  expect((await client.request.get(`${url}/pdf`)).status()).toBe(404);
});
