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
let field2: string; // another field in org A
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
const addLog = (org: string, job: string, body = "Demo done") =>
  one("insert into public.daily_logs (organization_id, job_id, body) values ($1, $2, $3) returning id", [org, job, body]);
const addPhoto = (org: string, job: string, log: string) =>
  one(
    "insert into public.files (organization_id, job_id, daily_log_id, storage_path, mime_type, size_bytes) values ($1, $2, $3, $4, 'image/jpeg', 100) returning id",
    [org, job, log, `${org}/${job}/${crypto.randomUUID()}.jpg`],
  );
const edit = (log: string) => affected("update public.daily_logs set body = 'Changed' where id = $1", [log]);
const remove = (log: string) => affected("delete from public.daily_logs where id = $1", [log]);

beforeAll(async () => {
  db = await createTestDb();
  alice = await createUser(db, "alice@example.com");
  bob = await createUser(db, "bob@example.com");
  field = await createUser(db, "field@example.com");
  field2 = await createUser(db, "field2@example.com");
  orgA = await asUser(db, alice, () => one("select public.create_organization('A') as id"));
  orgB = await asUser(db, bob, () => one("select public.create_organization('B') as id"));
  for (const user of [field, field2]) {
    await asService(db, () => db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, 'field')", [user, orgA]));
  }
  jobA = await createJob(alice, orgA);
  jobA2 = await createJob(alice, orgA);
  jobB = await createJob(bob, orgB);
});

afterAll(() => db.close());

describe("daily logs", () => {
  it("is dated today in New York and signed by whoever writes it", async () => {
    const log = await asUser(db, field, () => addLog(orgA, jobA));
    const [row] = await rows(
      "select author_id, log_date = (now() at time zone 'America/New_York')::date as today from public.daily_logs where id = $1",
      [log],
    );
    expect(row).toEqual({ author_id: field, today: true });
    await expect(
      asUser(db, field, () => db.query("insert into public.daily_logs (organization_id, job_id, body, author_id) values ($1, $2, 'x', $3)", [orgA, jobA, alice])),
    ).rejects.toThrow(DENIED);
    await expect(asUser(db, field, () => db.query("update public.daily_logs set author_id = $1 where id = $2", [alice, log]))).rejects.toThrow(DENIED);
    await expect(asUser(db, field, () => addLog(orgA, jobA, "   "))).rejects.toThrow(CHECK);
  });

  it("isolated per org", async () => {
    const log = await asUser(db, alice, () => addLog(orgA, jobA));
    await asUser(db, alice, () => addPhoto(orgA, jobA, log));
    await asUser(db, bob, async () => {
      expect(await rows("select id from public.daily_logs")).toEqual([]);
      expect(await rows("select id from public.files")).toEqual([]);
      expect(await edit(log)).toBe(0);
      expect(await remove(log)).toBe(0);
    });
    await expect(asUser(db, bob, () => addLog(orgA, jobA))).rejects.toThrow(DENIED);
    await expect(asUser(db, bob, () => addLog(orgB, jobA))).rejects.toThrow(FK);
    await expect(asUser(db, bob, () => addPhoto(orgB, jobB, log))).rejects.toThrow(DENIED);
    await expect(asAnon(db, () => rows("select id from public.daily_logs"))).rejects.toThrow(DENIED);
  });

  it("only author or admin can delete", async () => {
    const log = await asUser(db, field, () => addLog(orgA, jobA));
    expect(await asUser(db, field2, () => edit(log))).toBe(0);
    expect(await asUser(db, field2, () => remove(log))).toBe(0);
    expect(await asUser(db, field, () => edit(log))).toBe(1);
    expect(await asUser(db, field, () => remove(log))).toBe(1);
    const second = await asUser(db, field, () => addLog(orgA, jobA));
    expect(await asUser(db, alice, () => edit(second))).toBe(1);
    expect(await asUser(db, alice, () => remove(second))).toBe(1);
  });

  it("only author or admin adds photos, in the same job, and they leave with the log", async () => {
    const log = await asUser(db, field, () => addLog(orgA, jobA));
    await expect(asUser(db, field2, () => addPhoto(orgA, jobA, log))).rejects.toThrow(DENIED);
    await expect(asUser(db, alice, () => addPhoto(orgA, jobA2, log))).rejects.toThrow(FK);
    await asUser(db, field, () => addPhoto(orgA, jobA, log));
    // Added by the owner: the author still removes the whole log.
    await asUser(db, alice, () => addPhoto(orgA, jobA, log));
    expect(await asUser(db, field, () => remove(log))).toBe(1);
    expect(await rows("select id from public.files where daily_log_id = $1", [log])).toEqual([]);
  });
});
