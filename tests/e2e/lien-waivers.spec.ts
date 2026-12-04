import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { PDFParse } from "pdf-parse";
import en from "../../messages/en.json";
import { buildProposalSnapshot, canonicalHash } from "../../src/lib/documents/snapshot";
import { buildPurchaseOrderSnapshot } from "../../src/lib/purchasing/snapshot";
import type { Database, Json } from "../../src/lib/supabase/database.types";
import { generateToken, hashToken } from "../../src/lib/tokens";
import { addToOrg, createTestUser, createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  // Newest first: members leave before the owner removes the company.
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const w = en.waivers;
const i = en.invoices;
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

type Tables = Database["public"]["Tables"];

async function insert(query: PromiseLike<{ data: { id: string } | null; error: { message: string } | null }>) {
  const { data, error } = await query;
  expect(error).toBeNull();
  return data!;
}

/**
 * A company with a job sold through an accepted proposal:
 * contract of $1,605.00 ($105.00 of tax) and a 50% deposit invoice in draft.
 */
async function enter(page: Page) {
  const owner = track(await createTestUserWithOrg());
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

async function openInvoice(page: Page, jobId: string, kind: string) {
  await page.goto(`/jobs/${jobId}/invoices`);
  await page.getByRole("link").filter({ hasText: kind }).filter({ hasText: "INV-" }).first().click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
}

async function pay(page: Page, amount: string) {
  await page.getByRole("button", { name: i.recordPayment }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(i.amount).fill(amount);
  await dialog.getByRole("button", { name: i.savePayment }).click();
  await expect(dialog).toBeHidden();
}

async function generate(page: Page, form: "interim" | "final") {
  const create = page.getByRole("form", { name: w.generate });
  await create.getByLabel(w.form).selectOption(form);
  await create.getByRole("button", { name: w.generate }).click();
}

async function draw(page: Page) {
  const canvas = page.locator("canvas");
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 90, { steps: 8 });
  await page.mouse.move(box.x + 220, box.y + 50, { steps: 8 });
  await page.mouse.up();
}

async function textOf(bytes: Buffer): Promise<string> {
  const parser = new PDFParse({ data: new Uint8Array(bytes) });
  try {
    return (await parser.getText()).text.replace(/\s+/g, " ");
  } finally {
    await parser.destroy();
  }
}

test("owner signs a waiver for a payment; final waits for the whole contract; accounting only prepares", async ({ page }) => {
  expect(page.viewportSize()!.width).toBe(390);
  const owner = await enter(page);
  const { jobId, orgId } = owner;

  await openInvoice(page, jobId, i.kinds.deposit);
  const invoiceUrl = page.url();
  await pay(page, "802.50");

  // Half of the contract is open: no final waiver.
  await generate(page, "final");
  await expect(page.getByText(w.errors.notFullyPaid)).toBeVisible();

  await generate(page, "interim");
  await expect(page).toHaveURL(new RegExp(`/jobs/${jobId}/waivers`));
  const card = page.getByTestId("waiver").first();
  await expect(card).toContainText("$802.50");
  const fields = card.getByRole("form", { name: w.details });
  await expect(fields.getByLabel(w.fields.contractor_name)).toHaveValue("Ann Customer");
  await expect(fields.getByLabel(w.fields.owner_name)).toHaveValue("Ann Customer");

  // The job has no property data: nothing can be signed with a blank.
  await card.getByLabel(w.signerName).fill("Maria Oliveira");
  await draw(page);
  await card.getByRole("button", { name: w.sign, exact: true }).click();
  await expect(card.getByText(w.errors.missingFields)).toBeVisible();

  // We work for a builder on this one.
  await fields.getByLabel(w.fields.contractor_name).fill("Peach Builders LLC");
  for (const [name, value] of [["county", "Fulton"], ["city", "Atlanta"], ["property_county", "Cobb"], ["property_description", "12 Oak St"], ["signer_address", "1 Main St, Atlanta, GA"]] as const) {
    await fields.getByLabel(w.fields[name], { exact: true }).fill(value);
  }
  await fields.getByRole("button", { name: w.save }).click();
  await expect(card.getByRole("status")).toHaveText(w.saved);
  await expect(card.getByTestId("waiver-text")).toContainText("Peach Builders LLC");
  await fits(page);

  await draw(page);
  await card.getByRole("button", { name: w.sign, exact: true }).click();
  await expect(card.getByTestId("waiver-status")).toHaveText(w.statuses.signed);
  await expect(card.getByRole("form", { name: w.details })).toHaveCount(0);

  const href = await card.getByRole("link", { name: w.download }).getAttribute("href");
  const pdf = await page.request.get(href!);
  expect(pdf.status()).toBe(200);
  const text = await textOf(await pdf.body());
  for (const expected of ["NOTICE", "$802.50", "Peach Builders LLC", "Maria Oliveira"]) expect(text).toContain(expected);
  const stored = await db().from("lien_waivers").select("signed_pdf_path").eq("organization_id", orgId).single();
  expect((await db().storage.from("documents").download(stored.data!.signed_pdf_path!)).error).toBeNull();

  // Pay the rest: the final waiver is allowed.
  await page.goto(`/jobs/${jobId}/invoices`);
  await page.getByRole("button", { name: i.createFinal }).click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
  expect(page.url()).not.toBe(invoiceUrl);
  const finalUrl = page.url();
  await pay(page, "702.50");
  const accountant = track(await createTestUser());
  await addToOrg(accountant.id, orgId, "accounting");
  await pay(page, "100.00");
  await expect(page.getByRole("form", { name: w.generate })).toHaveCount(2);
  await page.getByRole("form", { name: w.generate }).first().getByLabel(w.form).selectOption("final");
  await page.getByRole("form", { name: w.generate }).first().getByRole("button", { name: w.generate }).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${jobId}/waivers`));
  const final = page.getByTestId("waiver").filter({ hasText: "$702.50" });
  await expect(final).toContainText(w.forms.final);
  await expect(final.getByLabel(w.fields.through_date)).toHaveCount(0);

  // Accounting prepares, and never signs.
  await page.context().clearCookies();
  await signIn(page, accountant.email, accountant.password);
  await expect(page.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  await page.goto(finalUrl);
  // A payment with a waiver stays until the draft is removed.
  const hundred = page.getByRole("listitem").filter({ hasText: "$100.00" }).filter({ has: page.getByRole("form", { name: w.generate }) });
  await hundred.getByRole("form", { name: w.generate }).getByRole("button", { name: w.generate }).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${jobId}/waivers`));
  const draft = page.getByTestId("waiver").filter({ hasText: "$100.00" });
  await expect(draft.getByTestId("waiver-status")).toHaveText(w.statuses.draft);
  await expect(draft.getByRole("button", { name: w.sign, exact: true })).toHaveCount(0);
  await expect(page.locator("canvas")).toHaveCount(0);
  await draft.getByLabel(w.fields.county, { exact: true }).fill("Cobb");
  await draft.getByRole("button", { name: w.save }).click();
  await expect(draft.getByRole("status")).toHaveText(w.saved);
  await page.goto(finalUrl);
  await page.getByRole("listitem").filter({ hasText: "$100.00" }).getByRole("button", { name: i.deletePayment }).click();
  await expect(page.getByText(i.errors.paymentHasWaiver)).toBeVisible();
  await page.goto(`/jobs/${jobId}/waivers`);
  await draft.getByRole("button", { name: w.remove }).click();
  await expect(draft).toHaveCount(0);
});

/** A job with the property data on it, a payable sub with a sent order of $1,000.00 and its approved bill. */
async function subJob() {
  const owner = track(await createTestUserWithOrg());
  const client = db();
  const org = owner.orgId;
  const customer = await insert(client.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann Customer" }).select("id").single());
  const job = await insert(
    client.from("jobs").insert({ organization_id: org, customer_id: customer.id, name: "Lee floors", deposit_bp: 5000, address_line1: "22 Site Ave", city: "Marietta", property_county: "Cobb" }).select("id").single(),
  );
  async function sub(name: string, company: string) {
    const contact = await insert(client.from("contacts").insert({ organization_id: org, type: "sub", name, company_name: company }).select("id").single());
    const token = generateToken();
    await insert(
      client.from("vendor_portal_links").insert({ organization_id: org, contact_id: contact.id, token_hash: hashToken(token), expires_at: new Date(Date.now() + 86_400_000).toISOString() }).select("id").single(),
    );
    return { id: contact.id, url: `/v/${token}` };
  }
  const tile = await sub("Tina Tile", "Tile Pros LLC");
  const other = await sub("Paul Paint", "Paint Crew LLC");
  const paper = { organization_id: org, contact_id: tile.id, received_on: "2026-12-01", status: "accepted" as const };
  await insert(
    client.from("contact_compliance_documents").insert({ ...paper, kind: "w9", storage_path: `${org}/${tile.id}/${randomUUID()}.pdf`, legal_name: "Tile Pros LLC", tax_classification: "llc_s", tin_type: "ein", tin_last4: "4321" }).select("id").single(),
  );
  await insert(
    client.from("contact_compliance_documents").insert({ ...paper, kind: "coi", storage_path: `${org}/${tile.id}/${randomUUID()}.pdf`, coverage: "general_liability", insurer: "Acme", policy_number: "GL-1", expires_on: "2099-01-01" }).select("id").single(),
  );

  const po = await client.from("purchase_orders").insert({ organization_id: org, job_id: job.id, contact_id: tile.id, kind: "work_order" } as Tables["purchase_orders"]["Insert"]).select("id, number").single();
  expect(po.error).toBeNull();
  const line = { description: "Set tile", qty: 1, unit: "each" as const, unitCostCents: 100_000, amountCents: 100_000 };
  await insert(
    client.from("purchase_order_lines").insert({ organization_id: org, purchase_order_id: po.data!.id, cost_type: "subcontractor", description: line.description, qty: 1, unit: "each", unit_cost_cents: 100_000, amount_cents: 100_000 }).select("id").single(),
  );
  const snapshot = buildPurchaseOrderSnapshot({
    org: { name: "E2E Co", address: null, phone: null, license: null, logoPath: null },
    vendor: { name: "Tina Tile", address: null, email: null, phone: null },
    job: { name: "Lee floors", address: "22 Site Ave, Marietta, GA" },
    number: po.data!.number, kind: "work_order", language: "en", issuedOn: "2026-12-03", scope: null, lines: [{ ...line, sortOrder: 0 }],
  });
  expect((await client.from("purchase_orders").update({ status: "sent", snapshot, document_hash: canonicalHash(snapshot), issued_on: "2026-12-03" }).eq("id", po.data!.id)).error).toBeNull();
  const bill = await insert(client.from("bills").insert({ organization_id: org, job_id: job.id, contact_id: tile.id, purchase_order_id: po.data!.id, bill_date: "2026-12-01", amount_cents: 100_000 }).select("id").single());
  expect((await client.from("bills").update({ status: "approved" }).eq("id", bill.id)).error).toBeNull();
  return { ...owner, jobId: job.id, billId: bill.id, tile, other };
}

async function payBill(page: Page, amount: string) {
  const form = page.getByRole("form", { name: en.bills.pay });
  await form.getByLabel(en.bills.paymentAmount).fill(amount);
  await form.getByRole("button", { name: en.bills.recordPayment }).click();
  await expect(page.getByTestId("bill-payments")).toContainText(`$${amount}`);
}

test("paying a sub asks for a waiver; the sub signs on the phone, another comes on paper", async ({ page, browser }) => {
  const { orgId, jobId, billId, tile, other } = await subJob();
  const accountant = track(await createTestUser());
  await addToOrg(accountant.id, orgId, "accounting");
  await signIn(page, accountant.email, accountant.password);
  await expect(page.getByRole("heading", { name: "E2E Co" })).toBeVisible();

  // Part of the order: interim. The rest: final. Neither payment waits for a waiver.
  await page.goto(`/bills/${billId}`);
  await payBill(page, "400.00");
  const payments = page.getByTestId("bill-payments").getByRole("listitem");
  await expect(payments.filter({ hasText: "$400.00" }).getByTestId("payment-waiver")).toContainText(w.statuses.requested);
  await payBill(page, "600.00");
  await expect(page.getByTestId("bill-status")).toHaveText(en.bills.statuses.paid);
  await expect(payments.filter({ hasText: "$600.00" }).getByTestId("payment-waiver")).toContainText(w.forms.final);

  await page.goto(`/jobs/${jobId}/waivers`);
  const cards = page.getByTestId("incoming-waiver");
  await expect(cards).toHaveCount(2);
  const interim = cards.filter({ hasText: "$400.00" });
  await expect(interim).toContainText(w.forms.interim);
  await expect(interim).toContainText("Tina Tile");
  await expect(interim.getByTestId("waiver-status")).toHaveText(w.statuses.requested);
  await fits(page);

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const vendor = await phone.newPage();
  const texts = en.documents.portal.waiver;
  await vendor.goto(tile.url);
  const list = vendor.getByTestId("portal-waivers").getByRole("listitem");
  await expect(list).toHaveCount(2);
  await list.filter({ hasText: "$400.00" }).getByRole("link", { name: texts.open }).click();
  const document = vendor.getByTestId("portal-waiver-text");
  await expect(document).toContainText("E2E Co");
  await expect(document).toContainText("NOTICE");
  const waiverUrl = vendor.url();
  // Another sub's link shows nothing of it.
  await vendor.goto(`${other.url}?waiver=${new URL(waiverUrl).searchParams.get("waiver")}`);
  await expect(vendor.getByRole("heading", { name: en.documents.portal.title })).toBeVisible();
  await expect(vendor.getByTestId("portal-waiver-text")).toHaveCount(0);
  expect(await vendor.content()).not.toMatch(/\$400\.00|Tile Pros/);

  await vendor.goto(waiverUrl);
  await vendor.getByLabel(texts.signerName).fill("Tina Tile");
  await vendor.getByLabel(texts.signerAddress).fill("9 Grout Rd, Marietta, GA");
  await draw(vendor);
  await vendor.getByRole("checkbox").check();
  await vendor.getByRole("button", { name: texts.sign }).click();
  await expect(vendor.getByText(texts.thanksTitle)).toBeVisible();
  await fits(vendor);
  await vendor.goto(tile.url);
  await expect(list).toHaveCount(1);
  await phone.close();

  await page.reload();
  await expect(interim.getByTestId("waiver-status")).toHaveText(w.statuses.signed);
  const pdf = await page.request.get((await interim.getByRole("link", { name: w.download }).getAttribute("href"))!);
  expect(pdf.status()).toBe(200);
  const text = await textOf(await pdf.body());
  for (const expected of ["NOTICE", "$400.00", "E2E Co", "Tina Tile", "9 Grout Rd"]) expect(text).toContain(expected);

  const final = cards.filter({ hasText: "$600.00" });
  await final.getByText(w.paper.title, { exact: true }).click();
  await final.locator('input[type="file"]').first().setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nscan") });
  await final.getByRole("button", { name: w.paper.attach }).click();
  await expect(final.getByTestId("waiver-status")).toHaveText(w.statuses.signed);
  await expect(final.getByRole("link", { name: w.paper.view })).toBeVisible();
  const stored = await db().from("lien_waivers").select("upload_file_id").eq("organization_id", orgId).eq("amount_cents", 60_000).single();
  expect(stored.data!.upload_file_id).toBeTruthy();
});
