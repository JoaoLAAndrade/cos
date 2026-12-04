import { type Page, expect, test } from "@playwright/test";
import ptBR from "../../messages/pt-BR.json";
import { createTestUserWithOrg, db, signIn, type TestUser } from "./helpers";

const cleanups: (() => Promise<void>)[] = [];
const track = <T extends TestUser>(user: T) => (cleanups.push(user.cleanup), user);

test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const l = ptBR.dailyLogs;

async function photo(page: Page, name: string) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 1800;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#753";
    context.fillRect(0, 0, 2400, 1800);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return { name, mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

test("daily logs with photos on a phone, in date order", async ({ page }) => {
  expect(page.viewportSize()!.width).toBe(390);
  const owner = track(await createTestUserWithOrg({ locale: "pt-BR" }));
  const admin = db();
  const org = owner.orgId;
  const customer = await admin.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann" }).select("id").single();
  const job = await admin.from("jobs").insert({ organization_id: org, customer_id: customer.data!.id, name: "Lee bath", deposit_bp: 5000 }).select("id").single();
  expect(job.error).toBeNull();
  const jobId = job.data!.id;

  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: "E2E Co" })).toBeVisible();
  await page.goto(`/jobs/${jobId}/logs`);
  await expect(page.getByText(l.none)).toBeVisible();

  const form = page.locator("section").filter({ hasText: l.new });
  const camera = form.getByLabel(ptBR.common.photoPicker.take);
  await expect(camera).toHaveAttribute("accept", "image/*");
  await expect(camera).toHaveAttribute("capture", "environment");
  const gallery = form.getByLabel(ptBR.common.photoPicker.choose);
  await expect(gallery).toHaveAttribute("accept", "image/*");
  await expect(gallery).not.toHaveAttribute("capture");
  await expect(gallery).toHaveAttribute("multiple");
  await form.getByLabel(l.date).fill("2026-12-02");
  await form.getByLabel(l.body).fill("Tile set in the shower");
  // One shot from the camera, then two from the gallery at once; one is taken back.
  await camera.setInputFiles(await photo(page, "one.png"));
  await gallery.setInputFiles([await photo(page, "two.png"), await photo(page, "three.png")]);
  await form.getByRole("listitem").filter({ hasText: "three.png" }).getByRole("button", { name: ptBR.common.photoPicker.remove }).click();
  await form.getByRole("button", { name: l.save }).click();

  const entry = page.getByRole("listitem", { name: "Tile set in the shower" });
  const thumbs = entry.getByRole("img");
  await expect(thumbs).toHaveCount(2);
  await expect(entry).toContainText("12/02/2026");
  await expect(form.getByLabel(l.body)).toHaveValue("");
  await expect(form.getByText("one.png")).toHaveCount(0);
  for (const index of [0, 1]) {
    await expect.poll(() => thumbs.nth(index).evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1600, 1200]);
  }

  // An older day, written later, goes below.
  await form.getByLabel(l.date).fill("2026-11-30");
  await form.getByLabel(l.body).fill("Demolition");
  await form.getByRole("button", { name: l.save }).click();
  const timeline = page.getByRole("listitem").filter({ hasText: /Demolition|Tile set/ });
  await expect(timeline).toHaveCount(2);
  await expect(timeline.first()).toContainText("Tile set");
  await expect(timeline.last()).toContainText("11/30/2026");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const opened = page.waitForEvent("popup");
  await thumbs.first().click();
  const popup = await opened;
  await expect(popup).toHaveURL(/\/object\/sign\/job-files\//);
  await popup.close();

  const files = await admin.from("files").select("daily_log_id, mime_type").eq("organization_id", org);
  expect(files.data).toHaveLength(2);
  expect(files.data!.every((f) => f.daily_log_id && f.mime_type === "image/jpeg")).toBe(true);

  const demolition = page.getByRole("listitem", { name: "Demolition" });
  await demolition.getByText(l.edit, { exact: true }).click();
  await demolition.getByLabel(l.body).fill("Demolition finished");
  await demolition.getByRole("button", { name: l.saveChanges }).click();
  await expect(page.getByRole("listitem", { name: "Demolition finished" })).toBeVisible();

  // One photo leaves, record and stored object, after being asked.
  const number = { number: 2 };
  const text = (message: string) => message.replace("{number}", String(number.number));
  await entry.getByRole("button", { name: text(l.deletePhoto) }).click();
  const ask = page.getByRole("alertdialog", { name: text(l.deletePhotoTitle) });
  await ask.getByRole("button", { name: ptBR.common.cancel }).click();
  await expect(thumbs).toHaveCount(2);
  await entry.getByRole("button", { name: text(l.deletePhoto) }).click();
  await ask.getByRole("button", { name: ptBR.common.confirmDelete }).click();
  await expect(thumbs).toHaveCount(1);
  await expect.poll(async () => (await admin.storage.from("job-files").list(`${org}/${jobId}`)).data?.length).toBe(1);
  expect((await admin.from("files").select("id").eq("organization_id", org)).data).toHaveLength(1);

  // Deleting a log also removes its photos.
  await entry.getByRole("button", { name: l.delete }).click();
  await expect(entry).toHaveCount(0);
  await expect.poll(async () => (await admin.storage.from("job-files").list(`${org}/${jobId}`)).data?.length).toBe(0);
  expect((await admin.from("files").select("id").eq("organization_id", org)).data).toEqual([]);
});
