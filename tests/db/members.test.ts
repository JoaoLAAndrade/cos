import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asAnon, asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;

let db: PGlite;
let alice: string; // owner of org A
let admin: string; // admin in org A
let pm: string; // pm in org A
let bob: string; // owner of org B
let orgA: string;
let orgB: string;

const createOrg = (userId: string, name: string) =>
  asUser(db, userId, async () => {
    const r = await db.query<{ id: string }>("select public.create_organization($1) as id", [name]);
    return r.rows[0].id;
  });
const addMember = (user: string, org: string, role: string) =>
  db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, $3)", [user, org, role]);
const setRole = (user: string, org: string, role: string) =>
  db.query("update public.memberships set role = $3 where user_id = $1 and organization_id = $2", [user, org, role]);
const remove = (user: string, org: string) =>
  db.query("delete from public.memberships where user_id = $1 and organization_id = $2", [user, org]);
const roleOf = async (user: string, org: string) =>
  (await db.query<{ role: string }>("select role from public.memberships where user_id = $1 and organization_id = $2", [user, org])).rows[0]?.role;
const names = async (org: string) =>
  (await db.query("select * from public.member_names($1) order by full_name", [org])).rows;
const upload = (name: string) =>
  db.query("insert into storage.objects (bucket_id, name) values ('logos', $1)", [name]);
const logos = async () =>
  (await db.query<{ name: string }>("select name from storage.objects where bucket_id = 'logos' order by name")).rows.map((r) => r.name);

beforeAll(async () => {
  db = await createTestDb();
  [alice, admin, pm, bob] = await Promise.all(
    ["alice", "admin", "pm", "bob"].map((n) => createUser(db, `${n}@example.com`)),
  );
  orgA = await createOrg(alice, "Org A");
  orgB = await createOrg(bob, "Org B");
  await asUser(db, alice, async () => {
    await addMember(admin, orgA, "admin");
    await addMember(pm, orgA, "pm");
  });
  await asService(db, async () => {
    for (const [id, name] of [[alice, "Alice"], [admin, "Andy"], [pm, "Pat"], [bob, "Bob"]]) {
      await db.query("update public.profiles set full_name = $2 where id = $1", [id, name]);
    }
    await upload(`${orgB}/logo.png`);
  });
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("member names", () => {
  it("a member reads colleagues' names and nothing else about them", async () => {
    await asUser(db, pm, async () => {
      expect(await names(orgA)).toEqual([
        { user_id: alice, full_name: "Alice" },
        { user_id: admin, full_name: "Andy" },
        { user_id: pm, full_name: "Pat" },
      ]);
      expect((await db.query("select id from public.profiles where id = $1", [alice])).rows).toHaveLength(0);
    });
  });

  it("outsiders and anon get no names", async () => {
    await asUser(db, bob, async () => expect(await names(orgA)).toEqual([]));
    await expect(asAnon(db, () => names(orgA))).rejects.toThrow(DENIED);
  });
});

describe("last owner", () => {
  it("cannot demote or remove themselves", async () => {
    await asUser(db, alice, async () => {
      await expect(setRole(alice, orgA, "admin")).rejects.toThrow(/last_owner/);
      await expect(remove(alice, orgA)).rejects.toThrow(/last_owner/);
      expect(await roleOf(alice, orgA)).toBe("owner");
    });
  });

  it("is protected from the server key too", async () => {
    await expect(asService(db, () => remove(alice, orgA))).rejects.toThrow(/last_owner/);
  });

  it("can step down once there is a second owner", async () => {
    await asUser(db, alice, async () => {
      await setRole(admin, orgA, "owner");
      await setRole(alice, orgA, "admin");
    });
    await asUser(db, admin, async () => {
      await expect(setRole(admin, orgA, "pm")).rejects.toThrow(/last_owner/);
      await setRole(alice, orgA, "owner");
      await setRole(admin, orgA, "admin");
    });
    expect(await roleOf(alice, orgA)).toBe("owner");
    expect(await roleOf(admin, orgA)).toBe("admin");
  });

  it("does not stop a whole company from being deleted", async () => {
    const owner = await createUser(db, "temporary@example.com");
    const org = await createOrg(owner, "Temporary");
    await asService(db, () => db.query("delete from public.organizations where id = $1", [org]));
    expect(await roleOf(owner, org)).toBeUndefined();
  });
});

describe("document numbers", () => {
  it("the server is recognised by its token, a stranger is refused", async () => {
    const next = () => db.query<{ n: string }>("select public.next_document_number($1, 'invoice') as n", [orgA]);
    expect((await asService(db, next)).rows[0].n).toBe("INV-1001");
    await expect(asUser(db, bob, next)).rejects.toThrow(DENIED);
  });
});

describe("logos bucket", () => {
  it("is private, small and images only", async () => {
    const r = await db.query("select public, file_size_limit::int as size, allowed_mime_types from storage.buckets where id = 'logos'");
    expect(r.rows).toEqual([{ public: false, size: 1048576, allowed_mime_types: ["image/png", "image/jpeg"] }]);
  });

  it("owner and admin write inside their company folder; members read it", async () => {
    await asUser(db, alice, () => upload(`${orgA}/a.png`));
    await asUser(db, admin, () => upload(`${orgA}/b.png`));
    await asUser(db, pm, async () => {
      expect(await logos()).toEqual([`${orgA}/a.png`, `${orgA}/b.png`]);
      await expect(upload(`${orgA}/c.png`)).rejects.toThrow(DENIED);
      expect((await db.query("delete from storage.objects where name = $1", [`${orgA}/a.png`])).affectedRows).toBe(0);
    });
  });

  it("nobody reaches another company's folder or a path without a company", async () => {
    await asUser(db, alice, async () => {
      expect(await logos()).not.toContain(`${orgB}/logo.png`);
      await expect(upload(`${orgB}/evil.png`)).rejects.toThrow(DENIED);
      await expect(upload("loose.png")).rejects.toThrow(DENIED);
      await expect(upload("not-a-company/x.png")).rejects.toThrow(DENIED);
      await expect(
        db.query("update storage.objects set name = $1 where name = $2", [`${orgB}/moved.png`, `${orgA}/a.png`]),
      ).rejects.toThrow(DENIED);
    });
    await asAnon(db, async () => expect(await logos()).toEqual([]));
  });

  it("a company can only point at a logo in its own folder", async () => {
    const point = (path: string) => db.query("update public.organizations set logo_path = $2 where id = $1", [orgA, path]);
    await asUser(db, alice, async () => {
      await expect(point(`${orgB}/logo.png`)).rejects.toThrow(/check constraint/i);
      await point(`${orgA}/a.png`);
    });
  });
});
