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

const o = ptBR.changeOrders;
const e = ptBR.estimates;
const b = ptBR.jobs.budget;
const c = { ...en.documents.public, ...en.documents.publicChangeOrder };
const errors = { ...en.documents.public.errors, ...en.documents.publicChangeOrder.errors };
const PHONE = { width: 390, height: 844 };

type Tables = Database["public"]["Tables"];

/** A Portuguese-speaking partner with a sold job: contract of $1,702.50 on two cost codes. */
async function enter(page: Page, status: "sold" | "lead" = "sold") {
  const owner = track(await createTestUserWithOrg({ locale: "pt-BR" }));
  const client = db();
  const org = owner.orgId;
  const insert = async (query: PromiseLike<{ data: { id: string } | null; error: { message: string } | null }>) => {
    const { data, error } = await query;
    expect(error).toBeNull();
    return data!;
  };
  const customer = await insert(client.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann Customer" }).select("id").single());
  const job = await insert(client.from("jobs").insert({ organization_id: org, customer_id: customer.id, name: "Lee living room", deposit_bp: 5000 }).select("id").single());
  if (status === "sold") {
    expect((await client.from("jobs").update({ status }).eq("id", job.id)).error).toBeNull();
    const code = await insert(client.from("cost_codes").insert({ organization_id: org, code: "09-600", name: "Flooring" }).select("id").single());
    await insert(
      client.from("catalog_items").insert({ organization_id: org, name: "Baseboard", cost_type: "material", unit: "lf", unit_cost_cents: 100, markup_bp: 10000, taxable: false }).select("id").single(),
    );
    const estimate = await insert(client.from("estimates").insert({ organization_id: org, job_id: job.id } as Tables["estimates"]["Insert"]).select("id").single());
    const budget = await insert(
      client.from("budgets").insert({ organization_id: org, job_id: job.id, estimate_id: estimate.id, contract_total_cents: 170250 }).select("id").single(),
    );
    const line = { organization_id: org, budget_id: budget.id };
    expect(
      (
        await client.from("budget_lines").insert([
          { ...line, cost_type: "material", cost_code_id: code.id, description: "Oak flooring", qty: 315, unit: "sqft", cost_cents: 55125, price_cents: 110250 },
          { ...line, cost_type: "labor", description: "Installation", qty: 300, unit: "sqft", cost_cents: 30000, price_cents: 60000 },
        ])
      ).error,
    ).toBeNull();
  }
  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  return { ...owner, jobId: job.id };
}

async function createOrder(page: Page, jobId: string) {
  await page.goto(`/jobs/${jobId}/change-orders`);
  await page.getByLabel(o.titleField).fill("Extra closet 40 sq ft");
  await page.getByRole("button", { name: o.create }).click();
  await expect(page).toHaveURL(/\/change-orders\/[0-9a-f-]{36}$/);
}

async function addClosetLine(page: Page) {
  await page.getByRole("button", { name: e.addItem }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText(e.customLine).click();
  await dialog.getByLabel(e.description).fill("Closet flooring");
  await dialog.getByLabel(e.unit, { exact: true }).selectOption("sqft");
  await dialog.getByLabel(e.manualQty.replace("{unit}", ptBR.catalog.units.sqft)).fill("40");
  await dialog.getByLabel(e.unitCost).fill("5.00");
  await dialog.getByLabel(e.markup).fill("50");
  await dialog.getByRole("button", { name: e.addLine }).click();
  await expect(dialog.getByRole("status")).toBeVisible();
  await dialog.getByRole("button", { name: e.done }).click();
}

async function send(page: Page, button: string, previous = "") {
  await page.getByRole("button", { name: button }).click();
  const field = page.getByLabel(o.link, { exact: true });
  await expect(field).toHaveValue(/\/co\/[A-Za-z0-9_-]{43}$/);
  if (previous) await expect(field).not.toHaveValue(previous);
  return field.inputValue();
}

async function visit(browser: Browser, url: string) {
  const context = await browser.newContext({ viewport: PHONE, hasTouch: true });
  cleanups.unshift(() => context.close());
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

async function sign(page: Page, name: string) {
  await page.getByLabel(c.fullName).first().fill(name);
  await page.getByRole("checkbox").check();
  const canvas = page.locator("canvas");
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 100);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + 30 + i * 30, box.y + 100 + (i % 2 ? -50 : 20), { steps: 4 });
  await page.mouse.up();
  await page.getByRole("button", { name: c.accept }).click();
}

const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

async function expectPdf(page: Page, url: string) {
  const response = await page.request.get(url);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("application/pdf");
  expect((await response.body()).subarray(0, 4).toString()).toBe("%PDF");
}

test("budget by cost code, a change order signed by the client, and the revised contract", async ({ page, browser }) => {
  const owner = await enter(page);
  await page.goto(`/jobs/${owner.jobId}/budget`);
  const flooring = page.getByRole("region", { name: "09-600 Flooring" });
  await expect(flooring.getByRole("listitem", { name: "Oak flooring" })).toContainText("$1,102.50");
  await expect(flooring.getByTestId("group-price")).toHaveText("$1,102.50");
  await expect(flooring.getByTestId("group-cost")).toHaveText("$551.25");
  await expect(page.getByRole("region", { name: b.noCode }).getByRole("listitem", { name: "Installation" })).toBeVisible();
  await expect(page.getByTestId("contract-original")).toHaveText("$1,702.50");
  await expect(page.getByTestId("contract-revised")).toHaveText("$1,702.50");
  await fits(page);

  const oak = page.getByRole("listitem", { name: "Oak flooring" });
  await oak.getByText(b.notes, { exact: true }).click();
  await oak.getByRole("textbox").fill("Deliver on Monday");
  await oak.getByRole("button", { name: b.saveNotes }).click();
  await expect(oak.getByRole("status")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("budget-note")).toHaveText("Deliver on Monday");

  await createOrder(page, owner.jobId);
  await addClosetLine(page);
  // From the catalog, then removed again.
  await page.getByRole("button", { name: e.addItem }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Baseboard" }).click();
  await expect(page.getByRole("dialog").getByRole("status")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: e.done }).click();
  const baseboard = page.getByRole("listitem", { name: "Baseboard" });
  await baseboard.getByText(e.editLine, { exact: true }).click();
  await baseboard.getByRole("button", { name: e.deleteLine }).click();
  await expect(baseboard).toHaveCount(0);
  await expect(page.getByTestId("total-total")).toContainText("300.00");
  await fits(page);

  const url = await send(page, o.send);
  await expect(page.getByText(o.statuses.open)).toBeVisible();
  await expect(page.getByRole("button", { name: o.delete, exact: true })).toHaveCount(0);
  // Sent: nothing can change any more.
  await expect(page.getByRole("button", { name: e.addItem })).toHaveCount(0);
  const orderUrl = page.url();

  const client = await visit(browser, url);
  await expect(client.getByRole("main")).toHaveAttribute("lang", "en");
  await expect(client.getByRole("heading", { level: 1 })).toHaveText(/^Change Order CO-\d+$/);
  await expect(client.getByText("Extra closet 40 sq ft")).toBeVisible();
  await expect(client.getByRole("listitem", { name: "Closet flooring" })).toContainText("40 sq ft × $7.50");
  await expect(client.getByTestId("change-order-total")).toHaveText("$300.00");
  await expect(client.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  const source = await client.content();
  // No cost, markup, database id or app text reaches the visitor.
  for (const secret of ["$5.00", "$200.00", "markup", "unit_cost", "costCents", owner.orgId, owner.jobId, o.send, en.changeOrders.send]) {
    expect(source).not.toContain(secret);
  }
  await fits(client);
  await expectPdf(client, `${url}/pdf`);

  await sign(client, "Ann Customer");
  await expect(client.getByText(c.thanksTitle)).toBeVisible();
  await client.reload();
  await expect(client.getByText(c.acceptedTitle)).toBeVisible();
  await expect(client.getByRole("button", { name: c.accept })).toHaveCount(0);
  await expectPdf(client, `${url}/pdf`);

  await page.goto(`/jobs/${owner.jobId}/budget`);
  const added = page.getByRole("listitem", { name: "Closet flooring" });
  await expect(added).toHaveAttribute("data-change-order", "true");
  await expect(added).toContainText(/CO-\d+/);
  await expect(page.getByRole("listitem", { name: "Oak flooring" })).not.toHaveAttribute("data-change-order", "true");
  await expect(page.getByTestId("contract-original")).toHaveText("$1,702.50");
  await expect(page.getByTestId("contract-changes")).toHaveText("$300.00");
  await expect(page.getByTestId("contract-revised")).toHaveText("$2,002.50");
  await fits(page);

  const data = db();
  expect((await data.from("invoices").select("kind, status, total_cents").eq("job_id", owner.jobId)).data).toEqual([
    { kind: "change_order", status: "draft", total_cents: 30000 },
  ]);
  const order = (await data.from("change_orders").select("id, number, signed_pdf_path").eq("job_id", owner.jobId).single()).data!;
  expect(order.signed_pdf_path).toBe(`${owner.orgId}/${owner.jobId}/change-order-${order.number}.pdf`);

  await page.goto(orderUrl);
  await expect(page.getByText(o.statuses.accepted)).toBeVisible();
  const appPdf = `/api/documents/change-order/${order.id}/pdf`;
  await expectPdf(page, new URL(appPdf, url).href);
  const anonymous = await client.request.get(new URL(appPdf, url).href);
  expect(anonymous.headers()["content-type"]).not.toBe("application/pdf");
  const other = track(await createTestUserWithOrg({ orgName: "Other Co" }));
  const stranger = await visit(browser, new URL("/login", url).href);
  await signIn(stranger, other.email, other.password);
  await expect(stranger.getByRole("heading", { name: "Other Co" })).toBeVisible();
  expect((await stranger.request.get(new URL(appPdf, url).href)).status()).toBe(404);
  expect((await stranger.goto(orderUrl))!.status()).toBe(404);
});

test("a new link replaces the old one, a revoked link dies, and a field user cannot send", async ({ page, browser }) => {
  const owner = await enter(page);
  await createOrder(page, owner.jobId);
  await addClosetLine(page);
  const orderUrl = page.url();

  const worker = track(await createTestUser());
  await addToOrg(worker.id, owner.orgId, "field");
  const field = await visit(browser, new URL("/login", orderUrl).href);
  await signIn(field, worker.email, worker.password);
  await expect(field.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  // The field has no change orders at all (role matrix).
  expect((await field.goto(orderUrl))!.status()).toBe(404);

  const first = await send(page, o.send);
  const second = await send(page, o.newLink, first);
  const client = await visit(browser, first);
  await expect(client.getByText(c.invalidTitle)).toBeVisible();
  expect((await client.request.get(`${first}/pdf`)).status()).toBe(404);

  await client.goto(second);
  await expect(client.getByTestId("change-order-total")).toHaveText("$300.00");
  await page.getByRole("button", { name: o.revoke }).click();
  await expect(page.getByText(o.statuses.revoked)).toBeVisible();
  // A page that was already open signs nothing.
  await sign(client, "Ann Customer");
  await expect(client.getByRole("alert").filter({ hasText: errors.invalidLink })).toBeVisible();
  expect((await db().from("budget_lines").select("id").eq("organization_id", owner.orgId).not("change_order_id", "is", null)).data).toEqual([]);
});

test("a draft change order is deleted after being asked", async ({ page }) => {
  const owner = await enter(page);
  await createOrder(page, owner.jobId);
  await addClosetLine(page);
  const number = (await db().from("change_orders").select("number").eq("job_id", owner.jobId).single()).data!.number;
  const ask = page.getByRole("alertdialog", { name: o.deleteTitle.replace("{number}", number) });
  await page.getByRole("button", { name: o.delete, exact: true }).click();
  await ask.getByRole("button", { name: ptBR.common.cancel }).click();
  await expect(ask).toHaveCount(0);
  await page.getByRole("button", { name: o.delete, exact: true }).click();
  await fits(page);
  await ask.getByRole("button", { name: ptBR.common.confirmDelete }).click();
  await expect(page).toHaveURL(/\/change-orders$/);
  await expect(page.getByText(o.none)).toBeVisible();
  expect((await db().from("change_orders").select("id").eq("organization_id", owner.orgId)).data).toEqual([]);
  expect((await db().from("change_order_lines").select("id").eq("organization_id", owner.orgId)).data).toEqual([]);
});

test("a job that is not sold has no budget and cannot get a change order", async ({ page }) => {
  const owner = await enter(page, "lead");
  await page.goto(`/jobs/${owner.jobId}/budget`);
  await expect(page.getByText(b.none)).toBeVisible();
  await page.goto(`/jobs/${owner.jobId}/change-orders`);
  await expect(page.getByText(o.needSale)).toBeVisible();
  await expect(page.getByRole("button", { name: o.create })).toHaveCount(0);
});
