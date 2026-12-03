import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;
const CHECK = /check constraint/i;
const FK = /foreign key constraint/i;

let db: PGlite;
let owner: string;
let pm: string;
let field: string;
let field2: string;
let accounting: string;
let outsider: string; // owner of another org
let org: string;
let job: string;
let sub: string;
let customer: string;

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const affected = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).affectedRows ?? 0;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;

type Extra = { status?: string; startOn?: string; dueOn?: string; user?: string; contact?: string };
const addTask = (by: string, extra: Extra = {}) =>
  asUser(db, by, () =>
    one(
      `insert into public.tasks (organization_id, job_id, title, status, start_on, due_on, assignee_user_id, assignee_contact_id)
       values ($1, $2, 'Tile', $3, $4, $5, $6, $7) returning id`,
      [org, job, extra.status ?? "todo", extra.startOn ?? null, extra.dueOn ?? null, extra.user ?? null, extra.contact ?? null],
    ),
  );
const set = (by: string, id: string, sql: string, params: unknown[] = []) =>
  asUser(db, by, () => affected(`update public.tasks set ${sql} where id = $1`, [id, ...params]));
const read = async (id: string) =>
  (await rows<{ title: string; status: string; completed_at: Date | null; assignee_user_id: string | null }>(
    "select * from public.tasks where id = $1",
    [id],
  ))[0];

beforeAll(async () => {
  db = await createTestDb();
  [owner, pm, field, field2, accounting, outsider] = await Promise.all(
    ["owner", "pm", "field", "field2", "accounting", "outsider"].map((n) => createUser(db, `${n}@example.com`)),
  );
  org = await asUser(db, owner, () => one("select public.create_organization('A') as id"));
  await asUser(db, outsider, () => one("select public.create_organization('B') as id"));
  await asService(db, async () => {
    for (const [user, role] of [[pm, "pm"], [field, "field"], [field2, "field"], [accounting, "accounting"]]) {
      await db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, $3)", [user, org, role]);
    }
  });
  await asUser(db, owner, async () => {
    customer = await one("insert into public.contacts (organization_id, type, name) values ($1, 'customer', 'C') returning id", [org]);
    sub = await one("insert into public.contacts (organization_id, type, name) values ($1, 'sub', 'S') returning id", [org]);
    job = await one("insert into public.jobs (organization_id, customer_id, name) values ($1, $2, 'J') returning id", [org, customer]);
  });
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("tasks: field", () => {
  it("field updates status of own task only", async () => {
    const mine = await addTask(pm, { user: field });
    const theirs = await addTask(pm, { user: field2 });
    expect(await set(field, mine, "status = 'in_progress'")).toBe(1);
    expect(await set(field, theirs, "status = 'done'")).toBe(0);
    expect((await read(mine)).status).toBe("in_progress");
    expect((await read(theirs)).status).toBe("todo");
  });

  it("field cannot change title", async () => {
    const mine = await addTask(pm, { user: field });
    for (const sql of ["title = 'Mine now'", "notes = 'n'", "due_on = '2027-01-01'", "assignee_user_id = null", "sort_order = 9"]) {
      await expect(set(field, mine, sql), sql).rejects.toThrow(DENIED);
    }
    await expect(set(field, mine, "status = 'done', title = 'Both'")).rejects.toThrow(DENIED);
    expect((await read(mine)).title).toBe("Tile");
  });

  it("field neither creates nor deletes, and accounting only reads", async () => {
    const mine = await addTask(pm, { user: field });
    await expect(addTask(field, { user: field })).rejects.toThrow(DENIED);
    await expect(addTask(accounting)).rejects.toThrow(DENIED);
    expect(await asUser(db, field, () => affected("delete from public.tasks where id = $1", [mine]))).toBe(0);
    expect(await set(accounting, mine, "status = 'done'")).toBe(0);
    expect(await asUser(db, accounting, () => rows("select id from public.tasks where id = $1", [mine]))).toHaveLength(1);
  });

  it("another company sees nothing", async () => {
    await addTask(pm);
    expect(await asUser(db, outsider, () => rows("select id from public.tasks"))).toHaveLength(0);
  });
});

describe("tasks: rules", () => {
  it("assignee contact must be a sub", async () => {
    await expect(addTask(pm, { contact: customer })).rejects.toThrow(/assignee contact must be a sub/);
    const task = await addTask(pm, { contact: sub });
    await expect(set(pm, task, "assignee_contact_id = $2", [customer])).rejects.toThrow(/assignee contact must be a sub/);
  });

  it("assignee user must be a member of the company", async () => {
    await expect(addTask(pm, { user: outsider })).rejects.toThrow(FK);
  });

  it("takes one assignee at most", async () => {
    await expect(addTask(pm, { user: field, contact: sub })).rejects.toThrow(CHECK);
  });

  it("is not due before it starts", async () => {
    await expect(addTask(pm, { startOn: "2026-12-05", dueOn: "2026-12-04" })).rejects.toThrow(CHECK);
    await addTask(pm, { startOn: "2026-12-04", dueOn: "2026-12-04" });
  });

  it("records when it was done, and forgets it when reopened", async () => {
    const task = await addTask(pm, { user: field });
    expect((await read(task)).completed_at).toBeNull();
    await set(field, task, "status = 'done'");
    const first = (await read(task)).completed_at;
    expect(first).not.toBeNull();
    await set(pm, task, "notes = 'later'");
    expect((await read(task)).completed_at).toEqual(first);
    await set(field, task, "status = 'todo'");
    expect((await read(task)).completed_at).toBeNull();
    expect((await read(await addTask(pm, { status: "done" }))).completed_at).not.toBeNull();
    await expect(set(pm, task, "completed_at = now()")).rejects.toThrow(DENIED);
  });

  it("is unassigned when its user leaves the company", async () => {
    const gone = await createUser(db, "gone@example.com");
    await asService(db, () => db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, 'field')", [gone, org]));
    const task = await addTask(pm, { user: gone });
    await asService(db, () => db.query("delete from public.memberships where user_id = $1", [gone]));
    expect((await read(task)).assignee_user_id).toBeNull();
  });
});
