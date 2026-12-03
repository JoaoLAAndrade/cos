import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asAnon, asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;

let db: PGlite;
let owner: string;
let pm: string;
let field: string;
let field2: string;
let accounting: string;
let outsider: string; // owner of another org
let org: string;
let job: string;
let otherJob: string; // job of the other org

type Entry = {
  id: string; user_id: string; job_id: string; clock_in_at: Date; clock_out_at: Date | null;
  in_lat: string | null; in_lng: string | null; in_accuracy_m: number | null; in_location_status: string;
  out_lat: string | null; out_location_status: string | null;
  edited_by: string | null; edited_at: Date | null; edit_reason: string | null;
};
type Loc = [lat: number | null, lng: number | null, accuracy: number | null, status: string | null];
const HERE: Loc = [33.749, -84.388, 12, "ok"];
const NOWHERE: Loc = [null, null, null, "denied"];

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;
const clockIn = (by: string, onJob = job, loc: Loc = HERE) => asUser(db, by, () => one("select public.clock_in($1, $2, $3, $4, $5) as id", [onJob, ...loc]));
const clockOut = (by: string, loc: Loc = HERE) => asUser(db, by, () => one("select public.clock_out($1, $2, $3, $4) as id", loc));
const edit = (by: string, id: string, inAt: string, outAt: string | null, reason: string | null) =>
  asUser(db, by, () => rows("select public.edit_time_entry($1, $2, $3, $4)", [id, inAt, outAt, reason]));
const read = async (id: string) => (await rows<Entry>("select * from public.time_entries where id = $1", [id]))[0];

beforeAll(async () => {
  db = await createTestDb();
  [owner, pm, field, field2, accounting, outsider] = await Promise.all(
    ["owner", "pm", "field", "field2", "accounting", "outsider"].map((n) => createUser(db, `${n}@example.com`)),
  );
  org = await asUser(db, owner, () => one("select public.create_organization('A') as id"));
  const other = await asUser(db, outsider, () => one("select public.create_organization('B') as id"));
  await asService(db, async () => {
    for (const [user, role] of [[pm, "pm"], [field, "field"], [field2, "field"], [accounting, "accounting"]]) {
      await db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, $3)", [user, org, role]);
    }
    const addJob = async (inOrg: string) => {
      const customer = await one("insert into public.contacts (organization_id, type, name) values ($1, 'customer', 'C') returning id", [inOrg]);
      return one("insert into public.jobs (organization_id, customer_id, name) values ($1, $2, 'J') returning id", [inOrg, customer]);
    };
    job = await addJob(org);
    otherJob = await addJob(other);
  });
}, 60_000);

beforeEach(async () => {
  await db.query("delete from public.time_entries");
});

afterAll(async () => {
  await db?.close();
});

describe("time clock", () => {
  it("every role clocks in and out of its own", async () => {
    for (const user of [owner, pm, field, accounting]) {
      const id = await clockIn(user);
      expect(await clockOut(user)).toBe(id);
      const entry = await read(id);
      expect(entry.user_id).toBe(user);
      // compared in the database: a JS Date drops the microseconds
      expect(await rows("select id from public.time_entries where id = $1 and clock_out_at > clock_in_at", [id])).toHaveLength(1);
      expect([entry.in_lat, entry.in_lng, entry.in_accuracy_m, entry.in_location_status]).toEqual(["33.749000", "-84.388000", 12, "ok"]);
      expect(entry.out_location_status).toBe("ok");
    }
  });

  it("second clock_in while open fails", async () => {
    await clockIn(field);
    await expect(clockIn(field)).rejects.toThrow(/time_entries_one_open|duplicate key/);
    await clockIn(field2); // one open entry per person, not per company
    expect(await rows("select id from public.time_entries where user_id = $1", [field])).toHaveLength(1);
    await clockOut(field);
    await clockIn(field);
  });

  it("clock_out without an open entry fails", async () => {
    await expect(clockOut(field)).rejects.toThrow(/no open time entry/);
    await clockIn(field2);
    await expect(clockOut(field)).rejects.toThrow(/no open time entry/);
  });

  it("clock_in ignores client time", async () => {
    const params = await rows<{ proname: string; args: string }>(
      "select proname, pg_get_function_arguments(oid) as args from pg_proc where proname in ('clock_in', 'clock_out')",
    );
    expect(params).toHaveLength(2);
    for (const fn of params) expect(fn.args, fn.proname).not.toMatch(/time|date/i);
    const before = Date.now();
    const entry = await read(await clockIn(field));
    expect(Math.abs(entry.clock_in_at.getTime() - before)).toBeLessThan(5_000);
  });

  it("users never write the table directly", async () => {
    await expect(
      asUser(db, field, () =>
        db.query("insert into public.time_entries (organization_id, user_id, job_id, clock_in_at, in_location_status) values ($1, $2, $3, '2020-01-01', 'ok')", [org, field, job]),
      ),
    ).rejects.toThrow(DENIED);
    const id = await clockIn(field);
    for (const user of [owner, field]) {
      await expect(asUser(db, user, () => db.query("update public.time_entries set clock_in_at = '2020-01-01' where id = $1", [id]))).rejects.toThrow(DENIED);
      await expect(asUser(db, user, () => db.query("delete from public.time_entries where id = $1", [id]))).rejects.toThrow(DENIED);
    }
  });

  it("denied location still records entry", async () => {
    const entry = await read(await clockIn(field, job, NOWHERE));
    expect([entry.in_lat, entry.in_lng, entry.in_location_status]).toEqual([null, null, "denied"]);
    await clockOut(field, [null, null, null, "unavailable"]);
    expect((await read(entry.id)).out_location_status).toBe("unavailable");
  });

  it("bad location data never blocks the clock", async () => {
    const bad: Loc[] = [[null, null, null, null], [null, null, null, "ok"], [91, 0, 5, "ok"], [0, 5000, 5, "ok"], [33, null, 5, "ok"]];
    for (const loc of bad) {
      const id = await clockIn(field, job, loc);
      await clockOut(field, loc);
      const entry = await read(id);
      expect([entry.in_lat, entry.in_lng, entry.in_accuracy_m, entry.in_location_status], String(loc)).toEqual([null, null, null, "unavailable"]);
      expect(entry.out_location_status).toBe("unavailable");
    }
    expect((await read(await clockIn(field, job, [33, -84, -1, "ok"]))).in_accuracy_m).toBeNull();
    // coordinates sent with a refusal are not kept
    expect((await read(await clockIn(field2, job, [33, -84, 5, "denied"]))).in_lat).toBeNull();
  });

  it("clock_in is refused on a job of another company, and to anonymous", async () => {
    await expect(clockIn(field, otherJob)).rejects.toThrow(DENIED);
    await expect(clockIn(outsider, job)).rejects.toThrow(DENIED);
    await expect(clockIn(field, "00000000-0000-0000-0000-000000000000")).rejects.toThrow(DENIED);
    await expect(asAnon(db, () => db.query("select public.clock_in($1, null, null, null, 'denied')", [job]))).rejects.toThrow(DENIED);
  });

  it("field reads only own entries", async () => {
    await clockIn(field);
    await clockIn(field2);
    const seenBy = async (user: string) => (await asUser(db, user, () => rows<Entry>("select * from public.time_entries"))).map((e) => e.user_id).sort();
    expect(await seenBy(field)).toEqual([field]);
    for (const user of [owner, pm, accounting]) expect(await seenBy(user)).toEqual([field, field2].sort());
    expect(await seenBy(outsider)).toEqual([]);
  });

  it("a person removed from the company keeps the history but no longer sees or clocks", async () => {
    const gone = await createUser(db, "gone@example.com");
    await asService(db, () => db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, 'field')", [gone, org]));
    const id = await clockIn(gone);
    await asService(db, () => db.query("delete from public.memberships where user_id = $1", [gone]));
    expect((await read(id)).user_id).toBe(gone);
    expect(await asUser(db, gone, () => rows("select id from public.time_entries"))).toHaveLength(0);
    await expect(clockOut(gone)).rejects.toThrow(/no open time entry/);
    await edit(pm, id, "2026-12-01T13:00:00Z", "2026-12-01T21:00:00Z", "left the company");
  });
});

describe("corrections", () => {
  const IN = "2026-12-01T13:00:00Z";
  const OUT = "2026-12-01T21:00:00Z";

  it("field cannot edit entry", async () => {
    const id = await clockIn(field);
    for (const user of [field, accounting, outsider]) {
      await expect(edit(user, id, IN, OUT, "forgot")).rejects.toThrow(DENIED);
    }
    expect((await read(id)).edited_by).toBeNull();
  });

  it("pm edit requires reason", async () => {
    const id = await clockIn(field);
    for (const reason of [null, "", "  ", "ab", " ab "]) {
      await expect(edit(pm, id, IN, OUT, reason), String(reason)).rejects.toThrow(/reason/);
    }
    await edit(pm, id, IN, OUT, "  forgot to clock out ");
    const entry = await read(id);
    expect(entry.clock_in_at.toISOString()).toBe("2026-12-01T13:00:00.000Z");
    expect(entry.clock_out_at!.toISOString()).toBe("2026-12-01T21:00:00.000Z");
    expect([entry.edited_by, entry.edit_reason]).toEqual([pm, "forgot to clock out"]);
    expect(entry.edited_at).not.toBeNull();
    expect(entry.in_location_status).toBe("ok");
  });

  it("clock out is after clock in, and no time is in the future", async () => {
    const id = await clockIn(field);
    await expect(edit(pm, id, OUT, IN, "swap")).rejects.toThrow(/check constraint/);
    await expect(edit(pm, id, IN, IN, "same")).rejects.toThrow(/check constraint/);
    await expect(edit(pm, id, "2099-01-01T00:00:00Z", null, "future")).rejects.toThrow(/future/);
    await expect(edit(pm, id, IN, "2099-01-01T00:00:00Z", "future")).rejects.toThrow(/future/);
  });

  it("fixes the clock in of an open entry, but does not reopen a closed one", async () => {
    const id = await clockIn(field);
    await edit(owner, id, IN, null, "came earlier");
    expect((await read(id)).clock_out_at).toBeNull();
    await edit(owner, id, IN, OUT, "left at 4");
    await expect(edit(owner, id, IN, null, "reopen")).rejects.toThrow(/clock out is required/);
  });
});
