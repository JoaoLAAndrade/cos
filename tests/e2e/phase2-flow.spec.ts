// Phase 2 acceptance: the whole flow, from adding the team to the dashboard and the 1099.
import { type Browser, expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import type { Database } from "../../src/lib/supabase/database.types";
import { createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";
import { ok, row, today } from "./seed";

type Tables = Database["public"]["Tables"];

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const s = en.settings;
const w = en.waivers;
const b = en.bills;
const c = en.contacts.compliance;
const portal = en.documents.portal;
const PHONE = { width: 390, height: 844 };
const PDF = { name: "paper.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") };
const COMPANY = "Flow Co";
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
const nextYear = `${Number(today.slice(0, 4)) + 1}-12-31`;

type Member = { email: string; password: string };

async function enterAs(page: Page, user: Member) {
  await page.context().clearCookies();
  await signIn(page, user.email, user.password);
  await expect(page.getByRole("heading", { name: COMPANY })).toBeVisible();
}

/** The owner adds a member on the screen; the member replaces the temporary password. */
async function addMember(page: Page, browser: Browser, name: string, role: "pm" | "field" | "accounting"): Promise<Member> {
  const email = `e2e-${role}-${Date.now()}@example.com`;
  cleanups.unshift(async () => {
    const { data } = await db().auth.admin.listUsers({ perPage: 1000 });
    const found = data.users.find((u) => u.email === email);
    // somebody who left a record in a kept company cannot be deleted, only banned
    if (found && (await db().auth.admin.deleteUser(found.id)).error) await db().auth.admin.updateUserById(found.id, { ban_duration: "876000h" });
  });
  await page.goto("/settings/members");
  await page.getByLabel(s.fullName).fill(name);
  await page.getByLabel(s.email).fill(email);
  await page.getByLabel(s.newMemberRole).selectOption(role);
  await page.getByRole("button", { name: s.addMember }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name })).toContainText(email);
  const temporary = await page.getByTestId("temp-password").first().innerText();
  const password = `${temporary}-own`;
  const context = await browser.newContext({ viewport: PHONE });
  const own = await context.newPage();
  await signIn(own, email, temporary);
  await expect(own).toHaveURL(/\/change-password$/);
  await own.locator('input[name="password"]').fill(password);
  await own.locator('input[name="confirm"]').fill(password);
  await own.getByRole("button", { name: en.auth.savePassword }).click();
  await expect(own.getByRole("heading", { name: COMPANY })).toBeVisible();
  await context.close();
  return { email, password };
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

test("phase 2 from end to end: team, schedule, work order, portal, clock, bill, waivers, dashboard and 1099", async ({ page, browser, baseURL }) => {
  test.setTimeout(420_000);
  expect(page.viewportSize()!.width).toBe(390);
  const owner = track(await createTestUserWithOrg({ orgName: COMPANY }));
  const org = owner.orgId;
  const client = db();
  const customer = await row(client.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann Customer" }).select("id").single());
  const subId = await row(client.from("contacts").insert({ organization_id: org, type: "sub", name: "Tina Tile", company_name: "Tile Pros LLC" }).select("id").single());
  const jobId = await row(
    client.from("jobs").insert({
      organization_id: org, customer_id: customer, name: "Lee floors", status: "in_progress", deposit_bp: 5000,
      address_line1: "22 Site Ave", city: "Marietta", property_city: "Marietta", property_county: "Cobb",
      property_owner_name: "Ann Customer", hired_by_name: "Ann Customer", property_legal_description: "22 Site Ave",
    }).select("id").single(),
  );
  const estimate = await row(client.from("estimates").insert({ organization_id: org, job_id: jobId } as Tables["estimates"]["Insert"]).select("id").single());
  const budget = await row(client.from("budgets").insert({ organization_id: org, job_id: jobId, estimate_id: estimate, contract_total_cents: 600_000 }).select("id").single());
  await ok(client.from("budget_lines").insert({
    organization_id: org, budget_id: budget, cost_type: "subcontractor", description: "Set tile", qty: 1, unit: "each", cost_cents: 250_000, price_cents: 600_000,
  } as Tables["budget_lines"]["Insert"]));
  const invoice = await row(
    client.from("invoices")
      .insert({ organization_id: org, job_id: jobId, number: "INV-1", kind: "deposit", issue_date: today, due_date: today, subtotal_cents: 400_000, total_cents: 400_000 })
      .select("id").single(),
  );
  await ok(client.from("invoices").update({ status: "sent" }).eq("id", invoice));

  // The owner builds the team.
  await enterAs(page, owner);
  const pm = await addMember(page, browser, "Paula Manager", "pm");
  const field = await addMember(page, browser, "Fred Field", "field");
  const accounting = await addMember(page, browser, "Ada Books", "accounting");

  // The pm plans a task and sends a work order from the budget.
  await enterAs(page, pm);
  const t = en.schedule;
  await page.goto(`/jobs/${jobId}/schedule`);
  const form = page.locator("section").filter({ hasText: t.new });
  if (!(await form.getByLabel(t.taskTitle).isVisible())) await form.getByText(t.new, { exact: true }).click();
  await form.getByLabel(t.taskTitle).fill("Prepare the floor");
  await form.getByLabel(t.start).fill(today);
  await form.getByLabel(t.due).fill(today);
  await form.getByLabel(t.assignee).selectOption({ label: "Fred Field" });
  await form.getByRole("button", { name: t.add }).click();
  await expect(page.getByRole("listitem", { name: "Prepare the floor" })).toBeVisible();

  const p = en.purchasing;
  await page.goto(`/jobs/${jobId}/purchase-orders`);
  const create = page.getByRole("form", { name: p.new });
  await create.getByLabel(p.vendor).selectOption({ label: `Tina Tile (${en.contacts.types.sub})` });
  await create.getByLabel(p.kind).selectOption("work_order");
  await create.getByRole("button", { name: p.create }).click();
  await expect(page.getByText("PO-1001")).toBeVisible();
  const orderUrl = page.url();
  const picker = page.getByRole("form", { name: p.fromBudget });
  await picker.getByRole("checkbox", { name: /Set tile/ }).check();
  await picker.getByRole("button", { name: p.addSelected }).click();
  await expect(page.getByTestId("po-total")).toHaveText("$2,500.00");
  await page.getByRole("button", { name: p.send, exact: true }).click();
  await expect(page.getByTestId("po-status")).toHaveText(p.statuses.sent);

  await page.goto(`/contacts/${subId}`);
  await page.getByRole("button", { name: en.contacts.portal.generate }).click();
  const link = page.getByLabel(en.contacts.portal.link, { exact: true });
  await expect(link).toHaveValue(/\/v\/[A-Za-z0-9_-]{43}$/);
  const portalUrl = await link.inputValue();

  // The sub accepts the order on the phone.
  const phone = await browser.newContext({ viewport: PHONE });
  const vendor = await phone.newPage();
  await vendor.goto(portalUrl);
  await vendor.getByTestId("portal-orders").getByRole("link", { name: portal.open }).click();
  await vendor.getByLabel(en.documents.public.fullName).first().fill("Tina Tile");
  await draw(vendor);
  await vendor.getByRole("checkbox").check();
  await vendor.getByRole("button", { name: en.documents.public.accept }).click();
  await expect(vendor.getByText(portal.order.thanksTitle)).toBeVisible();
  await page.goto(orderUrl);
  await expect(page.getByTestId("po-status")).toHaveText(p.statuses.accepted);

  // The field worker clocks in, with the location.
  const site = await browser.newContext({
    baseURL, viewport: PHONE, geolocation: { latitude: 33.95, longitude: -84.55, accuracy: 10 }, permissions: ["geolocation"],
  });
  const worker = await site.newPage();
  await enterAs(worker, field);
  await worker.goto("/time");
  await worker.getByLabel(en.time.job).selectOption({ label: "Lee floors" });
  await worker.getByRole("button", { name: en.time.clockIn, exact: true }).click();
  await expect(worker.getByText(/On the clock since/)).toBeVisible();
  await expect(worker.getByTestId("no-location")).toHaveCount(0);
  await expect(worker.locator("main")).not.toContainText("$");
  await site.close();

  // The sub sends the bill, the W-9 and the insurance.
  const u = portal.upload;
  await vendor.goto(portalUrl);
  await vendor.getByText(u.billTitle, { exact: true }).click();
  const bill = vendor.getByRole("form", { name: u.billTitle });
  await bill.getByLabel(u.against).selectOption({ index: 1 });
  await bill.getByLabel(u.number).fill("INV-77");
  await bill.getByLabel(u.amount).fill("2500.00");
  await bill.getByLabel(u.file).setInputFiles(PDF);
  await bill.getByRole("button", { name: u.sendBill }).click();
  await expect(vendor.getByText(u.billSent)).toBeVisible();

  await vendor.getByText(u.w9Title, { exact: true }).click();
  const w9 = vendor.getByRole("form", { name: u.w9Title });
  await w9.getByLabel(c.legalName).fill("Tile Pros LLC");
  await w9.getByLabel(c.tinType).selectOption("ein");
  await w9.getByLabel(c.tinLast4).fill("4321");
  await w9.getByLabel(u.file).setInputFiles(PDF);
  await w9.getByRole("button", { name: u.sendW9 }).click();
  await expect(w9.getByText(u.documentSent).or(vendor.getByText(u.documentSent)).first()).toBeVisible();

  await vendor.getByText(u.coiTitle, { exact: true }).click();
  const coi = vendor.getByRole("form", { name: u.coiTitle });
  await coi.getByLabel(c.expiresOn).fill(nextYear);
  await coi.getByLabel(u.file).setInputFiles(PDF);
  await coi.getByRole("button", { name: u.sendCoi }).click();
  await expect
    .poll(async () => (await client.from("contact_compliance_documents").select("id").eq("organization_id", org)).data!.length)
    .toBe(2);

  // Accounting accepts the papers, approves the bill and pays it.
  await enterAs(page, accounting);
  await page.goto(`/contacts/${subId}`);
  const accept = page.getByTestId("compliance-docs").getByRole("button", { name: c.accept });
  await expect(accept).toHaveCount(2);
  await accept.first().click();
  await expect(accept).toHaveCount(1);
  await accept.first().click();
  await expect(accept).toHaveCount(0);
  await expect(page.getByTestId("pay-block")).toHaveCount(0);
  await page.goto("/bills");
  await page.getByTestId("bill-list").getByRole("listitem").filter({ hasText: "INV-77" }).getByRole("link").click();
  await page.getByRole("button", { name: b.approve }).click();
  await expect(page.getByTestId("bill-status")).toHaveText(b.statuses.approved);
  await page.getByRole("form", { name: b.pay }).getByRole("button", { name: b.recordPayment }).click();
  await expect(page.getByTestId("bill-status")).toHaveText(b.statuses.paid);
  await expect(page.getByTestId("payment-waiver")).toContainText(w.statuses.requested);

  // The sub signs the lien waiver.
  await vendor.goto(portalUrl);
  await vendor.getByTestId("portal-waivers").getByRole("link", { name: portal.waiver.open }).click();
  await vendor.getByLabel(portal.waiver.signerName).fill("Tina Tile");
  await vendor.getByLabel(portal.waiver.signerAddress).fill("9 Grout Rd, Marietta, GA");
  await draw(vendor);
  await vendor.getByRole("checkbox").check();
  await vendor.getByRole("button", { name: portal.waiver.sign }).click();
  await expect(vendor.getByText(portal.waiver.thanksTitle)).toBeVisible();
  await phone.close();

  // The owner receives from the client and signs the company's waiver.
  const i = en.invoices;
  await enterAs(page, owner);
  await page.goto(`/jobs/${jobId}/invoices/${invoice}`);
  await page.getByRole("button", { name: i.recordPayment }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(i.amount).fill("3000.00");
  await dialog.getByRole("button", { name: i.savePayment }).click();
  await expect(dialog).toBeHidden();
  const generate = page.getByRole("form", { name: w.generate });
  await generate.getByLabel(w.form).selectOption("interim");
  await generate.getByRole("button", { name: w.generate }).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${jobId}/waivers`));
  const card = page.getByTestId("waiver").first();
  const fields = card.getByRole("form", { name: w.details });
  for (const [name, value] of [["county", "Cobb"], ["signer_address", "1 Main St, Atlanta, GA"]] as const) {
    await fields.getByLabel(w.fields[name], { exact: true }).fill(value);
  }
  await fields.getByRole("button", { name: w.save }).click();
  await expect(card.getByRole("status")).toHaveText(w.saved);
  await card.getByLabel(w.signerName).fill("Joao Owner");
  await draw(page);
  await card.getByRole("button", { name: w.sign, exact: true }).click();
  await expect(card.getByTestId("waiver-status")).toHaveText(w.statuses.signed);
  await expect(page.getByTestId("incoming-waiver").getByTestId("waiver-status")).toHaveText(w.statuses.signed);
  await fits(page);

  // The dashboard and the 1099 tell the same story.
  await page.goto("/dashboard");
  for (const [key, amount] of [["receivable", "$1,000.00"], ["payable", "$0.00"], ["collected", "$3,000.00"]] as const) {
    await expect(page.getByTestId(`dashboard-${key}`)).toHaveText(amount);
  }
  await fits(page);
  await page.goto(`/reports/1099?year=${today.slice(0, 4)}`);
  const sub = page.getByTestId("report-1099").getByRole("listitem", { name: "Tile Pros LLC" });
  await expect(sub).toContainText("$2,500.00");
  await expect(sub).toContainText("EIN XX-XXX4321");
  await expect(sub).toContainText(en.reports.nec.needs);
  await fits(page);
});
