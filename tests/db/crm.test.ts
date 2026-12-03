import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;

let db: PGlite;
let alice: string; // owner of org A
let bob: string; // owner of org B
let admin: string; // admin in org A
let field: string; // field in org A
let pm: string; // pm in org A
let both: string; // admin in org A and org B
let orgA: string;
let orgB: string;
let customerA: string;
let customerB: string;

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows;
const affected = async (sql: string, params: unknown[] = []) =>
  (await db.query(sql, params)).affectedRows ?? 0;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;

const createOrg = (userId: string, name: string) =>
  asUser(db, userId, () => one("select public.create_organization($1) as id", [name]));
const addContact = (org: string, name: string) =>
  one("insert into public.contacts (organization_id, type, name) values ($1, 'customer', $2) returning id", [org, name]);
const addJob = (org: string, customer: string, name = "Floors") =>
  one("insert into public.jobs (organization_id, customer_id, name) values ($1, $2, $3) returning id", [org, customer, name]);

beforeAll(async () => {
  db = await createTestDb();
  [alice, bob, admin, field, both, pm] = await Promise.all(
    ["alice", "bob", "admin", "field", "both", "pm"].map((n) => createUser(db, `${n}@example.com`)),
  );
  orgA = await createOrg(alice, "Org A");
  orgB = await createOrg(bob, "Org B");
  const addMember = (user: string, org: string, role: string) =>
    db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, $3)", [user, org, role]);
  await asUser(db, alice, async () => {
    await addMember(admin, orgA, "admin");
    await addMember(field, orgA, "field");
    await addMember(pm, orgA, "pm");
    await addMember(both, orgA, "admin");
    customerA = await addContact(orgA, "Customer A");
  });
  await asUser(db, bob, async () => {
    await addMember(both, orgB, "admin");
    customerB = await addContact(orgB, "Customer B");
  });
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("contacts", () => {
  it("member CRUD own contacts", async () => {
    await asUser(db, pm, async () => {
      const id = await addContact(orgA, "New Lead");
      expect(await rows("select name, state, created_by from public.contacts where id = $1", [id])).toEqual([
        { name: "New Lead", state: "GA", created_by: pm },
      ]);
      expect(await affected("update public.contacts set type = 'vendor', phone = '555-0100' where id = $1", [id])).toBe(1);
      // delete is reserved to owner/admin
      expect(await affected("delete from public.contacts where id = $1", [id])).toBe(0);
    });
    await asUser(db, admin, async () => {
      expect(await affected("delete from public.contacts where name = 'New Lead'")).toBe(1);
    });
  });

  it("cannot read other org contacts", async () => {
    await asUser(db, alice, async () => {
      expect(await rows("select id from public.contacts where organization_id = $1", [orgB])).toHaveLength(0);
      await expect(addContact(orgB, "Intruder")).rejects.toThrow(DENIED);
      expect(await affected("update public.contacts set name = 'hacked' where id = $1", [customerB])).toBe(0);
      expect(await affected("delete from public.contacts where id = $1", [customerB])).toBe(0);
    });
    expect(await rows("select name from public.contacts where organization_id = $1", [orgB])).toEqual([{ name: "Customer B" }]);
  });

  it("nobody can move a record to another organization or forge its author", async () => {
    // "both" belongs to the two orgs, so RLS alone would allow the move
    await asUser(db, both, async () => {
      await expect(db.query("update public.contacts set organization_id = $1 where id = $2", [orgB, customerA])).rejects.toThrow(DENIED);
      await expect(db.query("update public.contacts set created_by = $1 where id = $2", [bob, customerA])).rejects.toThrow(DENIED);
      await expect(db.query("insert into public.contacts (organization_id, type, name, created_by) values ($1, 'lead', 'x', $2)", [orgA, bob])).rejects.toThrow(DENIED);
    });
  });
});

describe("jobs", () => {
  it("cross-org insert with foreign customer_id fails", async () => {
    await asUser(db, alice, async () => {
      await expect(addJob(orgA, customerB)).rejects.toThrow(/foreign key/i);
      await expect(addJob(orgB, customerB)).rejects.toThrow();
      const job = await addJob(orgA, customerA, "Own");
      await expect(db.query("update public.jobs set customer_id = $1 where id = $2", [customerB, job])).rejects.toThrow(/foreign key/i);
    });
    // even a member of both orgs cannot link across them
    await expect(asUser(db, both, () => addJob(orgA, customerB))).rejects.toThrow(/foreign key/i);
    expect(await rows("select id from public.jobs where organization_id = $1", [orgB])).toHaveLength(0);
  });

  it("job deposit_bp defaults from organization", async () => {
    await asUser(db, alice, async () => {
      await db.query("update public.organizations set default_deposit_bp = 4000 where id = $1", [orgA]);
      const id = await addJob(orgA, customerA);
      expect(await rows("select deposit_bp, status from public.jobs where id = $1", [id])).toEqual([
        { deposit_bp: 4000, status: "lead" },
      ]);
      expect(
        await rows("insert into public.jobs (organization_id, customer_id, name, deposit_bp) values ($1, $2, 'Zero', 0) returning deposit_bp", [orgA, customerA]),
      ).toEqual([{ deposit_bp: 0 }]);
      await expect(db.query("update public.jobs set deposit_bp = 10001 where id = $1", [id])).rejects.toThrow(/check constraint/i);
    });
  });

  it("field role cannot change or delete job", async () => {
    const id = await asUser(db, alice, () => addJob(orgA, customerA, "Keep"));
    await asUser(db, field, async () => {
      expect(await affected("update public.jobs set status = 'estimating' where id = $1", [id])).toBe(0);
      expect(await affected("delete from public.jobs where id = $1", [id])).toBe(0);
    });
    await asUser(db, admin, async () => {
      expect(await affected("delete from public.jobs where id = $1", [id])).toBe(1);
    });
  });

  it("jobs are isolated per org", async () => {
    const id = await asUser(db, bob, () => addJob(orgB, customerB, "Secret"));
    await asUser(db, alice, async () => {
      expect(await rows("select id from public.jobs where id = $1", [id])).toHaveLength(0);
      expect(await affected("update public.jobs set name = 'hacked' where id = $1", [id])).toBe(0);
      expect(await affected("delete from public.jobs where id = $1", [id])).toBe(0);
    });
  });

  it("a customer with jobs cannot be deleted", async () => {
    await asUser(db, alice, async () => {
      await addJob(orgA, customerA);
      await expect(db.query("delete from public.contacts where id = $1", [customerA])).rejects.toThrow(/foreign key/i);
    });
  });
});
