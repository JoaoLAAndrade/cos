import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import type { Database } from "../../src/lib/supabase/database.types";
import { addToOrg, createTestUser, createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

type Tables = Database["public"]["Tables"];

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  // Newest first: members leave before the owner removes the company.
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const b = en.bills;
const c = en.contacts.compliance;
const PDF = { name: "invoice.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") };
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

/** A calendar day in New York, `days` from today. */
function day(days: number) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  return new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
const us = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;

async function row(query: PromiseLike<{ data: { id: string } | null; error: { message: string } | null }>) {
  const { data, error } = await query;
  expect(error).toBeNull();
  return data!.id;
}

/** A sub with a W-9 and a COI that ran out yesterday, a $400 order sent to it, and another bill due later. */
async function company() {
  const owner = track(await createTestUserWithOrg({ orgName: "Pay Co" }));
  const client = db();
  const org = owner.orgId;
  const customer = await row(client.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann" }).select("id").single());
  const subId = await row(client.from("contacts").insert({ organization_id: org, type: "sub", name: "Floor Guys" }).select("id").single());
  const vendor = await row(client.from("contacts").insert({ organization_id: org, type: "vendor", name: "Wood Supply" }).select("id").single());
  const jobId = await row(client.from("jobs").insert({ organization_id: org, customer_id: customer, name: "Lee floors", deposit_bp: 5000 }).select("id").single());
  const paper = { organization_id: org, contact_id: subId, received_on: day(-30), status: "accepted" as const };
  const docs = await client.from("contact_compliance_documents").insert([
    { ...paper, kind: "w9", storage_path: `${org}/${subId}/${randomUUID()}.pdf`, legal_name: "Floor Guys LLC", tax_classification: "llc_s", tin_type: "ein", tin_last4: "4321" },
    { ...paper, kind: "coi", storage_path: `${org}/${subId}/${randomUUID()}.pdf`, coverage: "general_liability", expires_on: day(-1) },
  ]);
  expect(docs.error).toBeNull();
  const poId = await row(client.from("purchase_orders").insert({ organization_id: org, job_id: jobId, contact_id: subId } as Tables["purchase_orders"]["Insert"]).select("id").single());
  await row(client.from("purchase_order_lines")
    .insert({ organization_id: org, purchase_order_id: poId, cost_type: "subcontractor", description: "Floors", qty: 1, unit: "each", unit_cost_cents: 40000, amount_cents: 40000 })
    .select("id").single());
  const sent = await client.from("purchase_orders").update({ status: "sent", snapshot: { vendor: { name: "Floor Guys" }, totalCents: 40000, lines: [] }, document_hash: "0".repeat(64), issued_on: day(0) }).eq("id", poId);
  expect(sent.error).toBeNull();
  await row(client.from("bills").insert({ organization_id: org, job_id: jobId, contact_id: vendor, cost_type: "material", vendor_ref: "LATER-9", bill_date: day(0), due_on: day(20), amount_cents: 7500 }).select("id").single());
  return { orgId: org, jobId, subId, poId };
}

async function enterAs(page: Page, orgId: string, role: "admin" | "pm" | "accounting" | "field") {
  const user = track(await createTestUser());
  await addToOrg(user.id, orgId, role);
  await page.context().clearCookies();
  await signIn(page, user.email, user.password);
  await expect(page.getByRole("heading", { name: "Pay Co" })).toBeVisible();
}

test("a bill goes from the project manager to approval, a blocked payment, a new COI and paid", async ({ page }) => {
  expect(page.viewportSize()!.width).toBe(390);
  const { orgId, jobId, subId, poId } = await company();

  await enterAs(page, orgId, "pm");
  await page.goto(`/jobs/${jobId}`);
  await page.getByRole("main").getByRole("link", { name: en.jobs.tabs.bills, exact: true }).click();
  const create = page.getByRole("form", { name: b.new });
  await create.getByLabel(b.vendor).selectOption({ label: `Floor Guys (${en.contacts.types.sub})` });
  await create.getByLabel(b.purchaseOrder).selectOption({ index: 1 });
  await create.getByLabel(b.vendorRef).fill("FG-100");
  await create.getByLabel(b.amount).fill("500");
  await create.getByLabel(b.dueOn).fill(day(5));
  // More than the order: a warning, not a block.
  await expect(create.getByText(b.overOrder)).toBeVisible();
  await create.locator('input[type="file"]').last().setInputFiles(PDF);
  await create.getByRole("button", { name: b.create }).click();
  const mine = page.getByTestId("bill-list").getByRole("listitem").filter({ hasText: "FG-100" });
  await expect(mine).toContainText(b.statuses.submitted);
  await expect(mine).toContainText("$500.00");
  await fits(page);
  await mine.getByRole("link").click();
  await expect(page.getByTestId("bill-status")).toHaveText(b.statuses.submitted);
  await expect(page.getByText(b.poOverbilled)).toBeVisible();
  await expect(page.getByRole("link", { name: b.file })).toBeVisible();
  await expect(page.getByRole("button", { name: b.approve })).toHaveCount(0);
  await expect(page.getByRole("form", { name: b.pay })).toHaveCount(0);
  const billUrl = page.url();

  // A billed order is not voided, and the pm does not turn a sub into something else.
  await page.goto(`/jobs/${jobId}/purchase-orders/${poId}`);
  await page.getByRole("button", { name: en.purchasing.void }).click();
  await expect(page.getByText(en.purchasing.errors.poHasBills)).toBeVisible();
  await page.goto(`/contacts/${subId}`);
  await page.getByLabel(en.contacts.type, { exact: true }).selectOption("vendor");
  await page.getByRole("button", { name: en.contacts.save, exact: true }).click();
  await expect(page.getByText(en.contacts.errors.subTypeLocked)).toBeVisible();

  await enterAs(page, orgId, "accounting");
  await page.getByRole("link", { name: b.title, exact: true }).filter({ visible: true }).click();
  const list = page.getByTestId("bill-list");
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await page.getByRole("link", { name: b.filters.due7, exact: true }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list).toContainText("FG-100");
  await fits(page);
  await list.getByRole("link").click();
  await page.getByRole("button", { name: b.approve }).click();
  await expect(page.getByTestId("bill-status")).toHaveText(b.statuses.approved);

  const expired = b.errors.coiExpired.replace("{date}", us(day(-1)));
  await expect(page.getByTestId("bill-pay-block")).toContainText(expired);
  const pay = page.getByRole("form", { name: b.pay });
  await expect(pay.getByLabel(b.paymentAmount)).toHaveValue("500.00");
  await pay.getByRole("button", { name: b.recordPayment }).click();
  await expect(pay.getByRole("alert")).toHaveText(expired);
  const none = await db().from("bill_payments").select("id").eq("organization_id", orgId);
  expect(none.data).toHaveLength(0);
  await fits(page);

  await page.goto(`/contacts/${subId}`);
  await page.getByText(c.addCoi, { exact: true }).click();
  const coi = page.getByRole("form", { name: c.addCoi });
  await coi.getByLabel(c.expiresOn).fill(day(200));
  await coi.locator('input[type="file"]').last().setInputFiles(PDF);
  await coi.getByRole("button", { name: c.saveCoi }).click();
  await expect(page.getByTestId("pay-block")).toHaveCount(0);

  await page.goto(billUrl);
  await expect(page.getByTestId("bill-pay-block")).toHaveCount(0);
  // A part first, then the rest.
  await pay.getByLabel(b.paymentAmount).fill("200");
  await pay.getByRole("button", { name: b.recordPayment }).click();
  await expect(page.getByTestId("bill-status")).toHaveText(b.statuses.partially_paid);
  await expect(pay.getByLabel(b.paymentAmount)).toHaveValue("300.00");
  await pay.getByRole("button", { name: b.recordPayment }).click();
  await expect(page.getByTestId("bill-status")).toHaveText(b.statuses.paid);
  await expect(page.getByTestId("bill-payments").getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("form", { name: b.pay })).toHaveCount(0);
  await expect(page.getByRole("button", { name: b.void })).toHaveCount(0);

  // Accounting cannot delete a payment.
  await expect(page.getByRole("button", { name: b.deletePayment })).toHaveCount(0);

  await page.goto(`/jobs/${jobId}/costing`);
  await expect(page.getByTestId("costing-spent")).toHaveText("$500.00");
  await expect(page.getByTestId("costing-billsApproved")).toHaveText("$500.00");
  await expect(page.getByTestId("costing-paidToVendors")).toHaveText("$500.00");
  await fits(page);

  // The other bill is refused with a reason, then voided.
  await page.goto("/bills?filter=waiting");
  await page.getByTestId("bill-list").getByRole("link").click();
  await page.getByText(b.reject, { exact: true }).click();
  await page.getByLabel(b.reason).fill("Wrong amount");
  await page.getByRole("button", { name: b.confirmReject }).click();
  await expect(page.getByTestId("bill-status")).toHaveText(b.statuses.rejected);
  await expect(page.getByText("Wrong amount")).toBeVisible();
  await page.getByRole("button", { name: b.void }).click();
  await expect(page.getByTestId("bill-status")).toHaveText(b.statuses.void);

  // The owner side deletes a wrong payment, after being asked.
  await enterAs(page, orgId, "admin");
  await page.goto(billUrl);
  const payments = page.getByTestId("bill-payments").getByRole("listitem");
  await payments.filter({ hasText: "$300.00" }).getByRole("button", { name: b.deletePayment }).click();
  const ask = page.getByRole("alertdialog", { name: b.deletePaymentTitle });
  await ask.getByRole("button", { name: en.common.cancel }).click();
  await expect(payments).toHaveCount(2);
  await payments.filter({ hasText: "$300.00" }).getByRole("button", { name: b.deletePayment }).click();
  await ask.getByRole("button", { name: en.common.confirmDelete }).click();
  await expect(ask).toHaveCount(0);
  await expect(payments).toHaveCount(1);
  await expect(page.getByTestId("bill-status")).toHaveText(b.statuses.partially_paid);

  await enterAs(page, orgId, "field");
  await expect(page.getByRole("link", { name: b.title, exact: true })).toHaveCount(0);
  await page.goto(billUrl);
  await expect(page.getByText("FG-100")).toHaveCount(0);
});
