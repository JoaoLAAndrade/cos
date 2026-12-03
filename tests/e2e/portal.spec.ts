import { randomUUID } from "node:crypto";
import { type Browser, expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import ptBR from "../../messages/pt-BR.json";
import { canonicalHash } from "../../src/lib/documents/snapshot";
import { buildPurchaseOrderSnapshot } from "../../src/lib/purchasing/snapshot";
import type { Database } from "../../src/lib/supabase/database.types";
import { generateToken, hashToken } from "../../src/lib/tokens";
import { addToOrg, createTestUser, createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

type Tables = Database["public"]["Tables"];

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  // Newest first: members leave before the owner removes the company.
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const portal = en.documents.portal;
const app = en.contacts.portal;
const PHONE = { width: 390, height: 844 };
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

async function row(query: PromiseLike<{ data: { id: string } | null; error: { message: string } | null }>) {
  const { data, error } = await query;
  expect(error).toBeNull();
  return data!.id;
}

/** Two subs with a sent work order, a bill and a task each, on a job of a client with an address and a phone. */
async function company() {
  const owner = track(await createTestUserWithOrg({ orgName: "Portal Co" }));
  const client = db();
  const org = owner.orgId;
  const customer = await row(
    client.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann", phone: "555-0100", email: "ann@client.test", address_line1: "1 Client Home Rd" }).select("id").single(),
  );
  const jobId = await row(
    client.from("jobs").insert({ organization_id: org, customer_id: customer, name: "Lee floors", deposit_bp: 5000, address_line1: "22 Site Ave", city: "Atlanta" }).select("id").single(),
  );
  const estimate = await row(client.from("estimates").insert({ organization_id: org, job_id: jobId } as Tables["estimates"]["Insert"]).select("id").single());
  const budget = await row(client.from("budgets").insert({ organization_id: org, job_id: jobId, estimate_id: estimate, contract_total_cents: 9_999_900 }).select("id").single());
  await row(
    client.from("budget_lines").insert({ organization_id: org, budget_id: budget, cost_type: "labor", description: "Secret budget line", qty: 1, unit: "each", cost_cents: 100, price_cents: 8_765_400 } as Tables["budget_lines"]["Insert"]).select("id").single(),
  );

  async function sub(name: string, work: string, unitCostCents: number) {
    const contactId = await row(client.from("contacts").insert({ organization_id: org, type: "sub", name }).select("id").single());
    const po = await client.from("purchase_orders").insert({ organization_id: org, job_id: jobId, contact_id: contactId, kind: "work_order" } as Tables["purchase_orders"]["Insert"]).select("id, number").single();
    expect(po.error).toBeNull();
    const line = { description: work, qty: 1, unit: "each" as const, unitCostCents, amountCents: unitCostCents };
    await row(
      client.from("purchase_order_lines").insert({ organization_id: org, purchase_order_id: po.data!.id, cost_type: "labor", description: work, qty: 1, unit: "each", unit_cost_cents: unitCostCents, amount_cents: unitCostCents }).select("id").single(),
    );
    const snapshot = buildPurchaseOrderSnapshot({
      org: { name: "Portal Co", address: null, phone: null, license: null, logoPath: null },
      vendor: { name, address: null, email: null, phone: null },
      job: { name: "Lee floors", address: "22 Site Ave, Atlanta, GA" },
      number: po.data!.number,
      kind: "work_order",
      language: "en",
      issuedOn: "2026-12-03",
      scope: null,
      lines: [{ ...line, sortOrder: 0 }],
    });
    // what send_purchase_order does for a signed-in user
    const sent = await client.from("purchase_orders").update({ status: "sent", snapshot, document_hash: canonicalHash(snapshot), issued_on: "2026-12-03" }).eq("id", po.data!.id);
    expect(sent.error).toBeNull();
    await row(client.from("bills").insert({ organization_id: org, job_id: jobId, contact_id: contactId, bill_date: "2026-12-01", amount_cents: unitCostCents, vendor_ref: `${work} bill` }).select("id").single());
    await row(client.from("tasks").insert({ organization_id: org, job_id: jobId, title: `${work} task`, notes: "Office only note", assignee_contact_id: contactId, due_on: "2026-12-10" }).select("id").single());
    return { contactId, poId: po.data!.id, number: po.data!.number, work };
  }

  const a = await sub("Floor Guys", "Sand floors", 123_400);
  const b = await sub("Paint Crew", "Paint walls", 567_800);
  return { orgId: org, jobId, a, b };
}

async function enterAsPm(page: Page, orgId: string) {
  const user = track(await createTestUser());
  await addToOrg(user.id, orgId, "pm");
  await page.context().clearCookies();
  await signIn(page, user.email, user.password);
  await expect(page.getByRole("heading", { name: "Portal Co" })).toBeVisible();
}

async function visit(browser: Browser, url: string) {
  const context = await browser.newContext({ viewport: PHONE });
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

async function draw(page: Page) {
  const pad = page.getByRole("img", { name: en.documents.public.signature });
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 90, { steps: 8 });
  await page.mouse.move(box.x + 220, box.y + 50, { steps: 8 });
  await page.mouse.up();
}

test("a sub opens the portal link, sees only their own work and signs the order; a revoked link shows nothing", async ({ page, browser }) => {
  const { orgId, jobId, a, b } = await company();

  await enterAsPm(page, orgId);
  await page.goto(`/contacts/${a.contactId}`);
  await expect(page.getByTestId("portal-state")).toHaveText(app.state.none);
  await page.getByRole("button", { name: app.generate }).click();
  const field = page.getByLabel(app.link, { exact: true });
  await expect(field).toHaveValue(/\/v\/[A-Za-z0-9_-]{43}$/);
  const url = await field.inputValue();
  await fits(page);

  const vendor = await visit(browser, url);
  const orders = vendor.getByTestId("portal-orders").getByRole("listitem");
  await expect(orders).toHaveCount(1);
  await expect(orders).toContainText(a.number);
  await expect(orders).toContainText("$1,234.00");
  await expect(vendor.getByTestId("portal-tasks")).toContainText("Sand floors task");
  await expect(vendor.getByTestId("portal-tasks")).toContainText("22 Site Ave");
  await expect(vendor.getByTestId("portal-bills")).toContainText("Sand floors bill");
  // Nothing of the other sub, of the client or of the sale, anywhere in what was sent to the browser.
  const secrets = /Paint|5,678|555-0100|Client Home|ann@client|Secret budget|99,999|87,654|Office only/;
  expect(await vendor.content()).not.toMatch(secrets);
  await expect(vendor.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await fits(vendor);

  // The other sub's order typed into the address is not there.
  await vendor.goto(`${url}?po=${b.poId}`);
  await expect(orders).toHaveCount(1);
  expect(await vendor.content()).not.toMatch(secrets);
  expect((await vendor.request.get(`${url}/po/${b.poId}/pdf`)).status()).toBe(404);

  await vendor.goto(url);
  await vendor.getByRole("link", { name: "PT", exact: true }).click();
  await expect(vendor.getByRole("heading", { name: ptBR.documents.portal.title })).toBeVisible();
  await vendor.getByRole("link", { name: "EN", exact: true }).click();
  await expect(vendor.getByRole("heading", { name: portal.title })).toBeVisible();

  await orders.getByRole("link", { name: portal.open }).click();
  await expect(vendor.getByTestId("portal-po-total")).toHaveText("$1,234.00");
  await expect(vendor.getByTestId("portal-po-lines")).toContainText("Sand floors");
  const pdf = await vendor.request.get(`${url}/po/${a.poId}/pdf`);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
  await vendor.getByLabel(en.documents.public.fullName).first().fill("Floyd Floors");
  await draw(vendor);
  await vendor.getByRole("checkbox").check();
  await vendor.getByRole("button", { name: en.documents.public.accept }).click();
  await expect(vendor.getByText(portal.order.thanksTitle)).toBeVisible();
  await fits(vendor);
  await vendor.reload();
  await expect(vendor.getByText(portal.order.acceptedTitle)).toBeVisible();
  await expect(vendor.getByRole("button", { name: en.documents.public.accept })).toHaveCount(0);
  const signed = await vendor.request.get(`${url}/po/${a.poId}/pdf`);
  expect(signed.status()).toBe(200);

  await page.goto(`/jobs/${jobId}/purchase-orders/${a.poId}`);
  await expect(page.getByTestId("po-status")).toHaveText(en.purchasing.statuses.accepted);

  await page.goto(`/contacts/${a.contactId}`);
  await expect(page.getByTestId("portal-state")).toContainText("Last opened");
  await page.getByRole("button", { name: app.revoke }).click();
  await expect(page.getByTestId("portal-state")).toHaveText(app.state.revoked);
  await vendor.goto(url);
  await expect(vendor.getByText(en.documents.public.invalidTitle)).toBeVisible();
  expect(await vendor.content()).not.toMatch(/Sand floors|Floor Guys|Portal Co/);
  expect((await vendor.request.get(`${url}/po/${a.poId}/pdf`)).status()).toBe(404);
  await vendor.context().close();
});

test("a sub sends a bill and a COI through the link; both wait for the office", async ({ page, browser }) => {
  const { orgId, a } = await company();
  const client = db();
  const token = generateToken();
  await row(
    client.from("vendor_portal_links").insert({ organization_id: orgId, contact_id: a.contactId, token_hash: hashToken(token), expires_at: new Date(Date.now() + 86_400_000).toISOString() }).select("id").single(),
  );
  // With a W-9 on file, only the insurance still blocks payment.
  await row(
    client
      .from("contact_compliance_documents")
      .insert({ organization_id: orgId, contact_id: a.contactId, kind: "w9", storage_path: `${orgId}/${a.contactId}/${randomUUID()}.pdf`, received_on: "2026-12-01", status: "accepted", legal_name: "Floor Guys LLC", tax_classification: "llc_s", tin_type: "ein", tin_last4: "4321" })
      .select("id")
      .single(),
  );

  const vendor = await browser.newContext({ viewport: PHONE }).then((context) => context.newPage());
  await vendor.goto(`/v/${token}`);
  const upload = portal.upload;
  // 3 MB goes through; the original name, with a TIN in it, goes nowhere.
  const pdf = (size: number) => ({ name: "w9 123-45-6789.pdf", mimeType: "application/pdf", buffer: Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(size)]) });

  await vendor.getByText(upload.billTitle, { exact: true }).click();
  const bill = vendor.getByRole("form", { name: upload.billTitle });
  await bill.getByLabel(upload.against).selectOption(`po:${a.poId}`);
  await bill.getByLabel(upload.number).fill("INV-77");
  await bill.getByLabel(upload.amount).fill("500.00");
  await bill.getByLabel(upload.file).setInputFiles(pdf(4 * 1024 * 1024 + 1));
  await bill.getByRole("button", { name: upload.sendBill }).click();
  await expect(bill.getByRole("alert")).toHaveText(upload.errors.fileTooLarge);
  await bill.getByLabel(upload.file).setInputFiles(pdf(3 * 1024 * 1024));
  await bill.getByRole("button", { name: upload.sendBill }).click();
  await expect(vendor.getByText(upload.billSent)).toBeVisible();
  const mine = vendor.getByTestId("portal-bills").getByRole("listitem").filter({ hasText: "INV-77" });
  await expect(mine).toContainText("$500.00");
  await expect(mine).toContainText(portal.billStatus.submitted);

  await vendor.getByText(upload.coiTitle, { exact: true }).click();
  const coi = vendor.getByRole("form", { name: upload.coiTitle });
  await coi.getByLabel(en.contacts.compliance.expiresOn).fill("2030-01-31");
  await coi.getByLabel(upload.file).setInputFiles(pdf(100));
  await coi.getByRole("button", { name: upload.sendCoi }).click();
  await expect(vendor.getByText(upload.documentSent)).toBeVisible();
  await fits(vendor);
  await vendor.context().close();

  const user = track(await createTestUser());
  await addToOrg(user.id, orgId, "accounting");
  await signIn(page, user.email, user.password);
  await expect(page.getByRole("heading", { name: "Portal Co" })).toBeVisible();
  await page.goto("/bills");
  const listed = page.getByTestId("bill-list").getByRole("listitem").filter({ hasText: "INV-77" });
  await expect(listed).toContainText(en.bills.statuses.submitted);
  await expect(listed).toContainText(en.bills.fromPortal);
  await listed.getByRole("link").click();
  await expect(page.getByTestId("bill-status")).toHaveText(en.bills.statuses.submitted);
  await expect(page.getByText(en.bills.fromPortal)).toBeVisible();
  await expect(page.getByRole("link", { name: en.bills.file })).toBeVisible();

  await page.goto(`/contacts/${a.contactId}`);
  const doc = page.getByTestId("compliance-docs").getByRole("listitem").filter({ hasText: en.contacts.compliance.coverages.general_liability });
  await expect(doc).toContainText(en.contacts.compliance.statuses.pending_review);
  // waiting for review does not pay
  await expect(page.getByTestId("pay-block")).toBeVisible();
  await doc.getByRole("button", { name: en.contacts.compliance.accept }).click();
  await expect(doc).toContainText(en.contacts.compliance.statuses.accepted);
  await expect(page.getByTestId("pay-block")).toHaveCount(0);
});
