import { createClient } from "@supabase/supabase-js";
import { expect, type Page, test } from "@playwright/test";
import ptBR from "../../messages/pt-BR.json";
import type { Database } from "../../src/lib/supabase/database.types";
import { addToOrg, createTestUser, createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const e = ptBR.expenses;

/** A real photo larger than the limit, drawn by the browser itself. */
async function photo(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 3000;
    canvas.height = 2000;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#357";
    context.fillRect(0, 0, 3000, 2000);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return { name: "receipt.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

/** A signed-in user outside the app, with the public key: only row level security protects the data. */
async function apiClient(user: TestUser) {
  const client = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  expect(error).toBeNull();
  return client;
}

test("an expense with a receipt photo, closed to another company", async ({ page }) => {
  const owner = track(await createTestUserWithOrg({ locale: "pt-BR" }));
  const admin = db();
  const org = owner.orgId;
  const vendor = await admin.from("contacts").insert({ organization_id: org, type: "vendor", name: "Bob Supply" }).select("id").single();
  const customer = await admin.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann" }).select("id").single();
  const job = await admin.from("jobs").insert({ organization_id: org, customer_id: customer.data!.id, name: "Lee bath", deposit_bp: 5000 }).select("id").single();
  expect(job.error).toBeNull();
  const jobId = job.data!.id;

  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  await page.goto(`/jobs/${jobId}/expenses`);
  await expect(page.getByText(e.none)).toBeVisible();

  await page.getByLabel(e.amount).fill("0");
  await page.getByLabel(e.description).fill("Thinset and grout");
  const picker = page.getByRole("group", { name: e.receipt });
  const camera = picker.getByLabel(ptBR.common.photoPicker.take);
  await expect(camera).toHaveAttribute("accept", "image/*");
  await expect(camera).toHaveAttribute("capture", "environment");
  const gallery = picker.getByLabel(ptBR.common.photoPicker.choose);
  await expect(gallery).toHaveAttribute("accept", "image/*,application/pdf");
  await expect(gallery).not.toHaveAttribute("capture");
  // One receipt per expense: the second pick replaces the first.
  await camera.setInputFiles({ ...(await photo(page)), name: "blurry.png" });
  await gallery.setInputFiles(await photo(page));
  await expect(picker.getByText("blurry.png")).toHaveCount(0);
  await page.getByRole("button", { name: e.save }).click();
  await expect(page.getByRole("alert").filter({ hasText: e.errors.nonPositive })).toBeVisible();

  await page.getByLabel(e.amount).fill("184.37");
  await page.getByLabel(e.vendor).selectOption(vendor.data!.id);
  await page.getByRole("button", { name: e.save }).click();
  const item = page.getByRole("listitem", { name: "Thinset and grout" });
  await expect(item).toContainText("$184.37");
  await expect(item).toContainText("Bob Supply");
  await expect(page.getByTestId("expenses-total")).toHaveText("$184.37");
  await expect(page.getByLabel(e.description)).toHaveValue("");
  const thumb = item.getByRole("img", { name: e.receipt });
  // Shrunk in the browser before the upload.
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1600, 1067]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const files = await admin.from("files").select("*").eq("organization_id", org);
  expect(files.data).toHaveLength(1);
  const [file] = files.data!;
  expect(file).toMatchObject({ job_id: jobId, mime_type: "image/jpeg", uploaded_by: owner.id });
  expect(file.storage_path).toMatch(new RegExp(`^${org}/${jobId}/[0-9a-f-]{36}\.jpg$`));

  // The owner of the file can sign it; the other company cannot, even with the exact path.
  const mine = await apiClient(owner);
  expect((await mine.storage.from("job-files").createSignedUrl(file.storage_path, 60)).error).toBeNull();
  const other = track(await createTestUserWithOrg({ orgName: "Other Co" }));
  const theirs = await apiClient(other);
  const signed = await theirs.storage.from("job-files").createSignedUrl(file.storage_path, 60);
  expect(signed.error).not.toBeNull();
  expect(signed.data).toBeNull();
  expect((await theirs.storage.from("job-files").download(file.storage_path)).error).not.toBeNull();
  expect((await theirs.storage.from("job-files").list(`${org}/${jobId}`)).data).toEqual([]);
  await theirs.storage.from("job-files").remove([file.storage_path]);
  const planted = await theirs.storage.from("job-files").upload(`${org}/${jobId}/planted.jpg`, new Blob(["x"], { type: "image/jpeg" }));
  expect(planted.error).not.toBeNull();
  expect((await theirs.from("files").select("id")).data).toEqual([]);
  expect((await theirs.from("job_expenses").select("id")).data).toEqual([]);
  expect((await admin.storage.from("job-files").list(`${org}/${jobId}`)).data).toHaveLength(1);

  // Editing keeps the receipt when no new file is chosen.
  await item.getByRole("button", { name: e.edit, exact: true }).click();
  const editing = item.getByRole("form", { name: e.edit });
  await expect(editing.getByLabel(e.amount)).toHaveValue("184.37");
  await expect(editing.getByLabel(e.vendor)).toHaveValue(vendor.data!.id);
  await editing.getByLabel(e.amount).fill("190.00");
  await editing.getByRole("button", { name: e.saveChanges }).click();
  await expect(editing).toHaveCount(0);
  await expect(page.getByTestId("expenses-total")).toHaveText("$190.00");
  await expect(thumb).toBeVisible();

  // A new receipt replaces the old one, file and record.
  await item.getByRole("button", { name: e.edit, exact: true }).click();
  await editing.getByRole("group", { name: e.receipt }).getByLabel(ptBR.common.photoPicker.choose).setInputFiles(await photo(page));
  await editing.getByRole("button", { name: e.saveChanges }).click();
  await expect(editing).toHaveCount(0);
  await expect.poll(async () => (await admin.storage.from("job-files").list(`${org}/${jobId}`)).data?.map((o) => `${org}/${jobId}/${o.name}`)).not.toContain(file.storage_path);
  expect((await admin.from("files").select("id").eq("organization_id", org)).data).toHaveLength(1);

  // Deleting the expense also removes the photo.
  await item.getByRole("button", { name: e.delete }).click();
  await expect(page.getByText(e.none)).toBeVisible();
  await expect.poll(async () => (await admin.storage.from("job-files").list(`${org}/${jobId}`)).data?.length).toBe(0);
  expect((await admin.from("files").select("id").eq("organization_id", org)).data).toEqual([]);
});

// The real storage stamps the owner of each object; the in-memory database only imitates it.
test("a colleague cannot remove another's upload; its uploader can discard it", async () => {
  const owner = track(await createTestUserWithOrg());
  const [first, second] = [track(await createTestUser()), track(await createTestUser())];
  for (const user of [first, second]) await addToOrg(user.id, owner.orgId, "pm");
  const admin = db();
  const org = owner.orgId;
  const customer = await admin.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann" }).select("id").single();
  const job = await admin.from("jobs").insert({ organization_id: org, customer_id: customer.data!.id, name: "Lee bath", deposit_bp: 5000 }).select("id").single();
  expect(job.error).toBeNull();
  const jobId = job.data!.id;
  const [mine, theirs] = [await apiClient(first), await apiClient(second)];
  const path = `${org}/${jobId}/${crypto.randomUUID()}.jpg`;
  const stored = async () => (await admin.storage.from("job-files").list(`${org}/${jobId}`)).data?.length;

  expect((await mine.storage.from("job-files").upload(path, new Blob(["x"], { type: "image/jpeg" }))).error).toBeNull();
  await theirs.storage.from("job-files").remove([path]);
  expect(await stored()).toBe(1);

  const file = await mine.from("files").insert({ organization_id: org, job_id: jobId, storage_path: path, mime_type: "image/jpeg", size_bytes: 1 }).select("id").single();
  expect(file.error).toBeNull();
  const args = { p_org: org, p_job: jobId, p_file: file.data!.id };
  expect((await theirs.rpc("discard_receipt", args)).data).toBeNull();
  expect((await mine.rpc("discard_receipt", args)).data).toBe(path);
  expect((await mine.storage.from("job-files").remove([path])).error).toBeNull();
  expect(await stored()).toBe(0);
});
