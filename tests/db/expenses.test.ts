import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asAnon, asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;
const CHECK = /check constraint/i;
const FK = /foreign key constraint/i;

let db: PGlite;
let alice: string; // owner of org A
let bob: string; // owner of org B
let field: string; // field in org A
let pm: string; // pm in org A
let orgA: string;
let orgB: string;
let jobA: string;
let jobA2: string;
let jobB: string;

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const affected = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).affectedRows ?? 0;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;

const createJob = (userId: string, org: string) =>
  asUser(db, userId, async () => {
    const customer = await one("insert into public.contacts (organization_id, name) values ($1, 'C') returning id", [org]);
    return one("insert into public.jobs (organization_id, customer_id, name) values ($1, $2, 'J') returning id", [org, customer]);
  });
const path = (org: string, job: string) => `${org}/${job}/${crypto.randomUUID()}.jpg`;
const addFile = (org: string, job: string, storagePath = path(org, job)) =>
  one(
    "insert into public.files (organization_id, job_id, storage_path, mime_type, size_bytes) values ($1, $2, $3, 'image/jpeg', 100) returning id",
    [org, job, storagePath],
  );
const addExpense = (org: string, job: string, cents = 1000, extra: { receipt?: string; vendor?: string } = {}) =>
  one(
    `insert into public.job_expenses (organization_id, job_id, spent_on, cost_type, description, amount_cents, receipt_file_id, vendor_id)
     values ($1, $2, '2026-12-02', 'material', 'Thinset', $3, $4, $5) returning id`,
    [org, job, cents, extra.receipt ?? null, extra.vendor ?? null],
  );
const upload = (name: string) => db.query("insert into storage.objects (bucket_id, name) values ('job-files', $1)", [name]);
const objects = async () => (await rows<{ n: number }>("select count(*)::int as n from storage.objects where bucket_id = 'job-files'"))[0].n;
const removeObject = (name: string) => affected("delete from storage.objects where name = $1", [name]);

beforeAll(async () => {
  db = await createTestDb();
  alice = await createUser(db, "alice@example.com");
  bob = await createUser(db, "bob@example.com");
  field = await createUser(db, "field@example.com");
  pm = await createUser(db, "pm@example.com");
  orgA = await asUser(db, alice, () => one("select public.create_organization('A') as id"));
  orgB = await asUser(db, bob, () => one("select public.create_organization('B') as id"));
  await asService(db, () => db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, 'field')", [field, orgA]));
  await asService(db, () => db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, 'pm')", [pm, orgA]));
  jobA = await createJob(alice, orgA);
  jobA2 = await createJob(alice, orgA);
  jobB = await createJob(bob, orgB);
});

afterAll(() => db.close());

describe("job expenses", () => {
  it("expense amount must be positive", async () => {
    for (const cents of [0, -1]) await expect(asUser(db, alice, () => addExpense(orgA, jobA, cents))).rejects.toThrow(CHECK);
  });

  it("isolated per org", async () => {
    const expense = await asUser(db, alice, () => addExpense(orgA, jobA));
    const file = await asUser(db, alice, () => addFile(orgA, jobA));
    await asUser(db, bob, async () => {
      expect(await rows("select id from public.job_expenses")).toEqual([]);
      expect(await rows("select id from public.files")).toEqual([]);
      expect(await affected("update public.job_expenses set amount_cents = 1 where id = $1", [expense])).toBe(0);
      expect(await affected("delete from public.job_expenses where id = $1", [expense])).toBe(0);
      expect(await affected("delete from public.files where id = $1", [file])).toBe(0);
    });
    await expect(asUser(db, bob, () => addExpense(orgA, jobA))).rejects.toThrow(DENIED);
    await expect(asUser(db, bob, () => addFile(orgA, jobA))).rejects.toThrow(DENIED);
    await expect(asAnon(db, () => rows("select id from public.job_expenses"))).rejects.toThrow(DENIED);
    await expect(asAnon(db, () => rows("select id from public.files"))).rejects.toThrow(DENIED);
  });

  it("never points at another company or another job", async () => {
    const foreignFile = await asUser(db, bob, () => addFile(orgB, jobB));
    const otherJobFile = await asUser(db, alice, () => addFile(orgA, jobA2));
    const foreignVendor = await asUser(db, bob, () => one("insert into public.contacts (organization_id, name) values ($1, 'V') returning id", [orgB]));
    await expect(asUser(db, alice, () => addExpense(orgA, jobB))).rejects.toThrow(FK);
    await expect(asUser(db, alice, () => addExpense(orgA, jobA, 1, { receipt: foreignFile }))).rejects.toThrow(FK);
    await expect(asUser(db, alice, () => addExpense(orgA, jobA, 1, { receipt: otherJobFile }))).rejects.toThrow(FK);
    await expect(asUser(db, alice, () => addExpense(orgA, jobA, 1, { vendor: foreignVendor }))).rejects.toThrow(FK);
    // The path of a file row must be inside its own company and job.
    for (const bad of [path(orgB, jobB), path(orgA, jobA2), "loose.jpg"]) {
      await expect(asUser(db, alice, () => addFile(orgA, jobA, bad))).rejects.toThrow(CHECK);
    }
  });

  it("field writes none, pm writes, only owner or admin deletes an expense", async () => {
    await expect(asUser(db, field, () => addExpense(orgA, jobA))).rejects.toThrow(DENIED);
    const expense = await asUser(db, pm, () => addExpense(orgA, jobA));
    expect(await asUser(db, pm, () => affected("delete from public.job_expenses where id = $1", [expense]))).toBe(0);
    expect(await asUser(db, alice, () => affected("delete from public.job_expenses where id = $1", [expense]))).toBe(1);
  });

  it("a receipt in use cannot be removed; the uploader removes a loose file", async () => {
    const file = await asUser(db, pm, () => addFile(orgA, jobA));
    await asUser(db, pm, () => addExpense(orgA, jobA, 5, { receipt: file }));
    await expect(asUser(db, alice, () => affected("delete from public.files where id = $1", [file]))).rejects.toThrow(FK);
    const loose = await asUser(db, alice, () => addFile(orgA, jobA));
    expect(await asUser(db, pm, () => affected("delete from public.files where id = $1", [loose]))).toBe(0);
    const own = await asUser(db, pm, () => addFile(orgA, jobA));
    expect(await asUser(db, pm, () => affected("delete from public.files where id = $1", [own]))).toBe(1);
  });
});

describe("job-files bucket", () => {
  it("is private and limited", async () => {
    const [bucket] = await rows("select public, file_size_limit::int as size, allowed_mime_types as types from storage.buckets where id = 'job-files'");
    expect(bucket).toEqual({ public: false, size: 5242880, types: ["image/jpeg", "image/png", "image/webp", "application/pdf"] });
  });

  it("members write under their own company and job only", async () => {
    await asUser(db, field, () => upload(path(orgA, jobA)));
    for (const bad of [path(orgB, jobB), path(orgA, jobB), `${orgA}/x.jpg`, "x.jpg"]) {
      await expect(asUser(db, alice, () => upload(bad))).rejects.toThrow(/row-level security/);
    }
  });

  it("another company reads, changes and deletes nothing", async () => {
    const name = path(orgA, jobA);
    await asUser(db, alice, () => upload(name));
    const total = await objects();
    expect(await asUser(db, bob, objects)).toBe(0);
    expect(await asAnon(db, objects)).toBe(0);
    expect(await asUser(db, bob, () => removeObject(name))).toBe(0);
    expect(await asUser(db, alice, () => affected("update storage.objects set name = name where name = $1", [name]))).toBe(0);
    expect(await objects()).toBe(total);
  });

  it("an object with a file record cannot be deleted before the record", async () => {
    const name = path(orgA, jobA);
    await asUser(db, alice, () => upload(name));
    const file = await asUser(db, alice, () => addFile(orgA, jobA, name));
    expect(await asUser(db, alice, () => removeObject(name))).toBe(0);
    await asUser(db, alice, () => affected("delete from public.files where id = $1", [file]));
    expect(await asUser(db, alice, () => removeObject(name))).toBe(1);
  });
});
