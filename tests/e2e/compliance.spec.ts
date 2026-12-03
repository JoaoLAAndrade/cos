import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import type { Database } from "../../src/lib/supabase/database.types";
import { addToOrg, createTestUser, createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  // Newest first: members leave before the owner removes the company.
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const t = en.contacts.compliance;
const PDF = { name: "w9 123-45-6789.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") };

/** A calendar day in New York, `days` from today. */
function day(days: number) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  return new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
const us = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;

async function sub(orgId: string, name: string) {
  const { data, error } = await db().from("contacts").insert({ organization_id: orgId, type: "sub", name }).select("id").single();
  expect(error).toBeNull();
  return data!.id;
}

async function seed(orgId: string, contactId: string, doc: Partial<Database["public"]["Tables"]["contact_compliance_documents"]["Insert"]>) {
  const { error } = await db()
    .from("contact_compliance_documents")
    .insert({
      organization_id: orgId,
      contact_id: contactId,
      kind: "coi",
      storage_path: `${orgId}/${contactId}/${randomUUID()}.pdf`,
      received_on: day(0),
      status: "accepted",
      coverage: "general_liability",
      expires_on: day(200),
      ...doc,
    });
  expect(error).toBeNull();
}

const W9 = { kind: "w9", coverage: null, expires_on: null, legal_name: "Floor Guys LLC", tax_classification: "llc_s", tin_type: "ein", tin_last4: "4321" } as const;

async function enterAs(page: Page, orgId: string, role: "accounting" | "pm") {
  const user = track(await createTestUser());
  await addToOrg(user.id, orgId, role);
  await signIn(page, user.email, user.password);
  await expect(page.getByRole("heading", { name: "Compliance Co" })).toBeVisible();
}

async function company() {
  return track(await createTestUserWithOrg({ orgName: "Compliance Co" })).orgId;
}

test("accounting files a sub's W-9 and COI and sees the alerts", async ({ page }) => {
  const orgId = await company();
  const contactId = await sub(orgId, "Floor Guys");
  await enterAs(page, orgId, "accounting");
  await page.goto(`/contacts/${contactId}`);
  const blocked = page.getByTestId("pay-block");
  await expect(blocked).toContainText(t.blocked.no_w9);

  await page.getByText(t.addW9, { exact: true }).click();
  const w9 = page.getByRole("form", { name: t.addW9 });
  await w9.getByLabel(t.legalName).fill("Floor Guys LLC");
  await w9.getByLabel(t.taxClassification).selectOption("llc_s");
  await w9.getByLabel(t.tinType).selectOption("ein");
  await w9.locator('input[type="file"]').last().setInputFiles(PDF);
  await w9.getByLabel(t.tinLast4).fill("56789");
  await w9.getByRole("button", { name: t.saveW9 }).click();
  await expect(w9.getByRole("alert")).toHaveText(t.errors.tinLast4);
  await w9.getByLabel(t.tinLast4).fill("6789");
  await w9.getByRole("button", { name: t.saveW9 }).click();

  const list = page.getByTestId("compliance-docs");
  await expect(list.getByText("EIN •••• 6789")).toBeVisible();
  await expect(blocked).toContainText(t.blocked.coi_expired);

  await page.getByText(t.addCoi, { exact: true }).click();
  const coi = page.getByRole("form", { name: t.addCoi });
  await coi.getByLabel(t.expiresOn).fill(day(10));
  await coi.getByLabel(t.insurer).fill("Acme Insurance");
  await coi.locator('input[type="file"]').last().setInputFiles(PDF);
  await coi.getByRole("button", { name: t.saveCoi }).click();

  const expiring = t.alerts.coiExpiringDays.replace("{days, plural, one {# day} other {# days}}", "10 days");
  await expect(page.getByTestId("compliance-alerts").getByText(expiring)).toBeVisible();
  await expect(blocked).toHaveCount(0);

  const stored = await db().from("contact_compliance_documents").select("kind, status, tin_last4, storage_path").eq("organization_id", orgId);
  expect(stored.data).toHaveLength(2);
  for (const doc of stored.data!) {
    expect(doc.status).toBe("accepted");
    // The original file name, which carried a TIN, is gone.
    expect(doc.storage_path).toMatch(new RegExp(`^${orgId}/${contactId}/[0-9a-f-]{36}\\.pdf$`));
  }

  const popup = page.waitForEvent("popup");
  const request = page.context().waitForEvent("request", (r) => r.url().includes("/storage/v1/object/sign/compliance/"));
  await list.getByRole("button", { name: t.open }).first().click();
  await popup;
  await request;

  await page.goto("/contacts");
  await expect(page.getByTestId("contact-list").getByRole("listitem").filter({ hasText: "Floor Guys" })).toContainText(expiring);
});

test("expired COI is red and blocks payment; a portal document waits for review", async ({ page }) => {
  const orgId = await company();
  const expired = await sub(orgId, "Late Sub");
  await seed(orgId, expired, W9);
  await seed(orgId, expired, { expires_on: day(-1) });
  const waiting = await sub(orgId, "New Sub");
  await seed(orgId, waiting, W9);
  await seed(orgId, waiting, { source: "portal" });
  await enterAs(page, orgId, "accounting");

  await page.goto("/contacts");
  const row = page.getByTestId("contact-list").getByRole("listitem").filter({ hasText: "Late Sub" });
  await expect(row.getByText(t.alerts.coi_expired)).toHaveAttribute("data-variant", "destructive");
  await expect(row.getByText(t.alerts.payBlocked)).toHaveAttribute("data-variant", "destructive");

  await page.goto(`/contacts/${expired}`);
  await expect(page.getByTestId("pay-block")).toContainText(t.blocked.coi_expired);
  await expect(page.getByTestId("compliance-alerts").getByText(t.alerts.coi_expired)).toHaveAttribute("data-variant", "destructive");

  await page.goto(`/contacts/${waiting}`);
  await expect(page.getByTestId("compliance-alerts").getByText(t.alerts.pending_review)).toBeVisible();
  await expect(page.getByTestId("pay-block")).toBeVisible();
  await page.getByRole("button", { name: t.accept }).click();
  await expect(page.getByTestId("pay-block")).toHaveCount(0);
  await expect(page.getByTestId("compliance-alerts").getByText(t.alerts.pending_review)).toHaveCount(0);

  const coi = page.getByTestId("compliance-docs").getByRole("listitem").filter({ hasText: t.coverages.general_liability });
  await coi.getByText(t.reject, { exact: true }).click();
  await coi.getByLabel(t.reason).fill("Wrong company");
  await coi.getByRole("button", { name: t.confirmReject }).click();
  await expect(coi).toContainText("Wrong company");
  await expect(page.getByTestId("pay-block")).toBeVisible();
});

test("a project manager sees the COI validity and nothing of the W-9", async ({ page }) => {
  const orgId = await company();
  const contactId = await sub(orgId, "Floor Guys");
  await seed(orgId, contactId, W9);
  await seed(orgId, contactId, { expires_on: day(10) });
  await enterAs(page, orgId, "pm");
  await page.goto(`/contacts/${contactId}`);
  const docs = page.getByTestId("compliance-docs");
  await expect(docs).toContainText(us(day(10)));
  await expect(page.getByText("4321")).toHaveCount(0);
  await expect(page.getByText("Floor Guys LLC")).toHaveCount(0);
  await expect(page.getByText("W-9")).toHaveCount(0);
  await expect(page.getByText(t.addCoi, { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: t.open })).toHaveCount(0);
  // With an accepted W-9 on file the database says payable, though this role cannot read it.
  await expect(page.getByTestId("pay-block")).toHaveCount(0);
});
