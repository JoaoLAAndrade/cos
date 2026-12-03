import { type Browser, expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import ptBR from "../../messages/pt-BR.json";
import { formatUSD } from "../../src/lib/format";
import { createTestUser, db, signIn, type TestUser } from "./helpers";

// Phase 1 acceptance: one job from onboarding to profit, using only the screens.

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const { contacts: c, jobs: j, estimates: e, proposals: p, invoices: i, changeOrders: o } = en;
const { expenses: x, dailyLogs: l } = en;
const sign = en.documents.public;
const signOrder = { ...en.documents.public, ...en.documents.publicChangeOrder };
const usd = (cents: number) => formatUSD(cents, "en");

// A message that was not found shows up as "namespace.key".
const RAW_KEY = new RegExp(`(?<![\\w@./-])(${Object.keys(en).join("|")})\\.[a-z]\\w*`, "i");

async function noRawKeys(page: Page) {
  await expect(page.locator("main").first()).toBeVisible();
  const text = await page.evaluate(() =>
    [
      document.title,
      document.body.innerText,
      ...Array.from(document.querySelectorAll("[aria-label],[placeholder],[alt],[title]")).flatMap((node) =>
        ["aria-label", "placeholder", "alt", "title"].map((name) => node.getAttribute(name) ?? ""),
      ),
      // Texts inside closed <details> and menus are not part of innerText.
      ...Array.from(document.querySelectorAll("summary, option, label, button, legend")).map((node) => node.textContent ?? ""),
    ].join("\n"),
  );
  expect(text.match(RAW_KEY)?.[0], page.url()).toBeUndefined();
}

async function fits(page: Page) {
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth), page.url()).toBeLessThanOrEqual(width);
}

async function visit(browser: Browser, page: Page, url: string) {
  const context = await browser.newContext({ viewport: page.viewportSize(), hasTouch: true });
  cleanups.unshift(() => context.close());
  const visitor = await context.newPage();
  await visitor.goto(url);
  return visitor;
}

async function accept(visitor: Page, sign: { fullName: string; accept: string; thanksTitle: string }) {
  await visitor.getByLabel(sign.fullName).first().fill("Ann Customer");
  await visitor.getByRole("checkbox").check();
  const canvas = visitor.locator("canvas");
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await visitor.mouse.move(box.x + 30, box.y + 100);
  await visitor.mouse.down();
  for (let n = 1; n <= 8; n++) await visitor.mouse.move(box.x + 30 + n * 30, box.y + 100 + (n % 2 ? -50 : 20), { steps: 4 });
  await visitor.mouse.up();
  await visitor.getByRole("button", { name: sign.accept }).click();
  await expect(visitor.getByText(sign.thanksTitle)).toBeVisible();
}

async function sendLink(page: Page, button: string, label: string, path: string) {
  await page.getByRole("button", { name: button, exact: true }).click();
  const field = page.getByLabel(label, { exact: true });
  await expect(field).toHaveValue(new RegExp(`/${path}/[A-Za-z0-9_-]{43}$`));
  return field.inputValue();
}

/** Sends the draft invoice of this kind, pays it in full and returns its total as shown. */
async function billAndCollect(page: Page, jobId: string, kind: string) {
  await page.goto(`/jobs/${jobId}/invoices`);
  await page.getByRole("link").filter({ hasText: kind }).filter({ hasText: "INV-" }).first().click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
  const url = await sendLink(page, i.send, i.link, "i");
  const total = (await page.getByTestId("invoice-total").innerText()).trim();
  await page.getByRole("button", { name: i.recordPayment }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(i.amount).fill(total.replace(/[$,]/g, ""));
  await dialog.getByLabel(i.method).selectOption("zelle");
  await dialog.getByRole("button", { name: i.savePayment }).click();
  await expect(page.getByTestId("invoice-status")).toHaveText(i.statuses.paid);
  await expect(page.getByTestId("invoice-balance")).toHaveText("$0.00");
  await fits(page);
  return { url, total, page: page.url() };
}

async function addRoom(page: Page, name: string, length: string, width: string, items: string[]) {
  const summary = page.locator("summary").getByText(e.addRoom);
  const form = page.getByTestId("new-room");
  if (!(await form.getByLabel(e.roomName).isVisible())) await summary.click();
  await form.getByLabel(e.roomName).fill(name);
  await form.getByLabel(e.lengthFt).fill(length);
  await form.getByLabel(e.widthFt).fill(width);
  await form.getByRole("button", { name: e.addRoom }).click();
  const room = page.getByRole("region", { name });
  await room.getByRole("button", { name: e.addItem }).click();
  const dialog = page.getByRole("dialog");
  for (const item of items) {
    await dialog.getByRole("button", { name: item }).click();
    await expect(dialog.getByRole("status")).toHaveText(e.added.replace("{name}", item));
  }
  await dialog.getByRole("button", { name: e.done }).click();
  await expect(dialog).toBeHidden();
  for (const item of items) await expect(room.getByRole("listitem", { name: item })).toBeVisible();
}

async function photo(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 600;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#753";
    context.fillRect(0, 0, 800, 600);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return { name: "site.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

for (const viewport of [
  { name: "phone 390x844", width: 390, height: 844 },
  { name: "desktop 1280x800", width: 1280, height: 800 },
]) {
  test.describe(viewport.name, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("phase 1: onboarding to job costing and daily log", async ({ page, browser }) => {
      test.setTimeout(420_000);

      // Onboarding.
      const owner = track(await createTestUser());
      await signIn(page, owner.email, owner.password);
      await expect(page).toHaveURL(/\/onboarding$/);
      await noRawKeys(page);
      await page.locator('input[name="name"]').fill("Acceptance Floors");
      await page.getByRole("button", { name: en.auth.createCompany }).click();
      await expect(page.getByRole("heading", { name: "Acceptance Floors" })).toBeVisible();

      // Customer and job.
      await page.goto("/contacts");
      await page.getByText(c.new, { exact: true }).click();
      await page.getByLabel(c.type, { exact: true }).selectOption("customer");
      await page.getByLabel(c.name, { exact: true }).fill("Ann Customer");
      await page.getByRole("button", { name: c.create }).click();
      await expect(page).toHaveURL(/\/contacts\/[0-9a-f-]{36}$/);
      const contactUrl = page.url();
      await page.goto("/jobs/new");
      await page.getByLabel(j.customer).selectOption({ label: "Ann Customer" });
      await page.getByLabel(j.name, { exact: true }).fill("Lee first floor");
      await page.getByRole("button", { name: j.create }).click();
      await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}$/);
      const jobId = page.url().split("/").pop()!;

      // Estimate: two rooms, LVP and tile.
      await page.goto(`/jobs/${jobId}/estimate`);
      await page.getByRole("button", { name: e.create }).click();
      await addRoom(page, "Living Room", "20", "15", ["EDIT · LVP material", "EDIT · LVP install labor"]);
      await addRoom(page, "Bathroom", "10", "8", ["EDIT · Tile material", "EDIT · Tile install labor"]);
      await fits(page);
      const contract = (await page.getByTestId("total-total").innerText()).trim();
      const cents = (value: string) => Number(value.replace(/[^0-9-]/g, ""));
      expect(cents(contract)).toBeGreaterThan(0);

      // Proposal accepted through the public link.
      await page.goto(`/jobs/${jobId}/proposal`);
      const proposalUrl = await sendLink(page, p.generate, p.link, "p");
      const customer = await visit(browser, page, proposalUrl);
      await expect(customer.getByTestId("proposal-total")).toHaveText(contract);
      await noRawKeys(customer);
      await fits(customer);
      await accept(customer, sign);

      // Deposit paid.
      const deposit = await billAndCollect(page, jobId, i.kinds.deposit);
      expect(cents(deposit.total)).toBe(Math.round(cents(contract) / 2));

      // Change order accepted, billed and paid.
      await page.goto(`/jobs/${jobId}/change-orders`);
      await page.getByLabel(o.titleField).fill("Extra closet 40 sq ft");
      await page.getByRole("button", { name: o.create }).click();
      await expect(page).toHaveURL(/\/change-orders\/[0-9a-f-]{36}$/);
      const orderUrl = page.url();
      await page.getByRole("button", { name: e.addItem }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByText(e.customLine).click();
      await dialog.getByLabel(e.description).fill("Closet flooring");
      await dialog.getByLabel(e.unit, { exact: true }).selectOption("sqft");
      await dialog.getByLabel(e.manualQty.replace("{unit}", en.catalog.units.sqft)).fill("40");
      await dialog.getByLabel(e.unitCost).fill("5.00");
      await dialog.getByLabel(e.markup).fill("50");
      await dialog.getByRole("button", { name: e.addLine }).click();
      await expect(dialog.getByRole("status")).toBeVisible();
      await dialog.getByRole("button", { name: e.done }).click();
      const coUrl = await sendLink(page, o.send, o.link, "co");
      const approver = await visit(browser, page, coUrl);
      await expect(approver.getByTestId("change-order-total")).toHaveText("$300.00");
      await noRawKeys(approver);
      await accept(approver, signOrder);
      const extra = await billAndCollect(page, jobId, i.kinds.change_order);
      expect(extra.total).toBe("$300.00");

      // Final invoice: the rest of the original contract.
      await page.goto(`/jobs/${jobId}/invoices`);
      await page.getByRole("button", { name: i.createFinal }).click();
      await expect(page.getByTestId("invoice-status")).toHaveText(i.statuses.draft);
      const final = await billAndCollect(page, jobId, i.kinds.final);
      expect(cents(deposit.total) + cents(final.total)).toBe(cents(contract));
      const receipt = await visit(browser, page, final.url);
      await expect(receipt.getByText(en.documents.publicInvoice.paidTitle)).toBeVisible();
      await noRawKeys(receipt);

      // Expense.
      await page.goto(`/jobs/${jobId}/expenses`);
      await page.getByLabel(x.amount).fill("184.37");
      await page.getByLabel(x.description).fill("Thinset and grout");
      await page.getByRole("button", { name: x.save }).click();
      await expect(page.getByTestId("expenses-total")).toHaveText("$184.37");

      // Job costing shows the profit.
      const received = cents(contract) + 30000;
      await page.goto(`/jobs/${jobId}/costing`);
      await expect(page.getByTestId("costing-sold")).toHaveText(usd(received));
      await expect(page.getByTestId("costing-spent")).toHaveText("$184.37");
      await expect(page.getByTestId("costing-received")).toHaveText(usd(received));
      await expect(page.getByTestId("costing-profit")).toHaveText(usd(received - 18437));
      await fits(page);

      // Daily log with a photo.
      await page.goto(`/jobs/${jobId}/logs`);
      const form = page.locator("section").filter({ hasText: l.new });
      await form.getByLabel(l.body).fill("Floor finished");
      await form.getByLabel(en.common.photoPicker.choose).setInputFiles(await photo(page));
      await form.getByRole("button", { name: l.save }).click();
      const thumb = page.getByRole("listitem", { name: "Floor finished" }).getByRole("img");
      await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(800);

      // Every screen, in both languages, without raw message keys.
      const screens = [
        "/", "/contacts", contactUrl, "/jobs", "/jobs/new", `/jobs/${jobId}`, "/catalog", "/settings", "/settings/members",
        ...["estimate", "proposal", "budget", "change-orders", "invoices", "expenses", "costing", "logs"].map((tab) => `/jobs/${jobId}/${tab}`),
        orderUrl, final.page,
      ];
      for (const messages of [en, ptBR]) {
        const locale = messages === en ? "en" : "pt-BR";
        expect((await db().from("profiles").update({ locale }).eq("id", owner.id)).error).toBeNull();
        await page.context().addCookies([{ name: "cos_locale", value: locale, url: "http://localhost:3100" }]);
        await page.goto(`/jobs/${jobId}/costing`);
        await expect(page.getByRole("link", { name: messages.jobs.back })).toBeVisible();
        for (const screen of screens) {
          expect((await page.goto(screen))!.status(), screen).toBe(200);
          await noRawKeys(page);
          await fits(page);
        }
        const signedOut = await visit(browser, page, new URL("/login", proposalUrl).href);
        await signedOut.context().addCookies([{ name: "cos_locale", value: locale, url: "http://localhost:3100" }]);
        await signedOut.reload();
        await expect(signedOut.getByRole("button", { name: messages.auth.signIn })).toBeVisible();
        await noRawKeys(signedOut);
      }
    });
  });
}
