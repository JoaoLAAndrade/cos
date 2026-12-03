import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asAnon, asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;
const TABLES = ["organizations", "profiles", "memberships", "document_counters"];

let db: PGlite;
let alice: string; // owner of org A
let bob: string; // owner of org B
let pm: string; // pm in org A
let admin: string; // admin in org A
let loner: string; // no organization
let orgA: string;
let orgB: string;

async function createOrg(userId: string, name: string): Promise<string> {
  return asUser(db, userId, async () => {
    const r = await db.query<{ id: string }>("select public.create_organization($1) as id", [name]);
    return r.rows[0].id;
  });
}

async function nextNumber(org: string, kind: string): Promise<string> {
  const r = await db.query<{ n: string }>("select public.next_document_number($1, $2) as n", [org, kind]);
  return r.rows[0].n;
}

const select = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows;
const affected = async (sql: string, params: unknown[] = []) =>
  (await db.query(sql, params)).affectedRows ?? 0;
const addMember = (user: string, org: string, role: string) =>
  db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, $3)", [user, org, role]);
const roleOf = async (user: string, org: string) =>
  (await select("select role from public.memberships where user_id = $1 and organization_id = $2", [user, org]));
const orgName = async (org: string) =>
  (await db.query<{ name: string }>("select name from public.organizations where id = $1", [org])).rows[0]?.name;

beforeAll(async () => {
  db = await createTestDb();
  [alice, bob, pm, admin, loner] = await Promise.all(
    ["alice", "bob", "pm", "admin", "loner"].map((n) => createUser(db, `${n}@example.com`)),
  );
  orgA = await createOrg(alice, "Org A");
  orgB = await createOrg(bob, "Org B");
  await asUser(db, alice, async () => {
    await addMember(pm, orgA, "pm");
    await addMember(admin, orgA, "admin");
  });
  await asService(db, () => nextNumber(orgB, "estimate"));
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("organizations", () => {
  it("create_organization makes caller owner", async () => {
    await asUser(db, alice, async () => {
      expect(await roleOf(alice, orgA)).toEqual([{ role: "owner" }]);
      expect(await select("select name, timezone, document_language, sales_tax_enabled, sales_tax_bp, default_deposit_bp, proposal_valid_days, created_by from public.organizations")).toEqual([
        { name: "Org A", timezone: "America/New_York", document_language: "en", sales_tax_enabled: false, sales_tax_bp: 0, default_deposit_bp: 5000, proposal_valid_days: 30, created_by: alice },
      ]);
    });
  });

  it("create_organization rejects a blank name and a caller without a user", async () => {
    await expect(createOrg(loner, "   ")).rejects.toThrow(/check constraint/i);
    await expect(
      asService(db, () => db.query("select public.create_organization('Ghost')")),
    ).rejects.toThrow(DENIED);
  });

  it("user A cannot see org B", async () => {
    await asUser(db, alice, async () => {
      expect(await select("select id from public.organizations where id = $1", [orgB])).toHaveLength(0);
      expect(await select("select id from public.memberships where organization_id = $1", [orgB])).toHaveLength(0);
      expect(await select("select kind from public.document_counters where organization_id = $1", [orgB])).toHaveLength(0);
      expect(await select("select id from public.profiles where id = $1", [bob])).toHaveLength(0);
    });
  });

  it("user without a membership sees no organization data", async () => {
    await asUser(db, loner, async () => {
      for (const table of ["organizations", "memberships", "document_counters"]) {
        expect(await select(`select * from public.${table}`)).toHaveLength(0);
      }
    });
  });

  it("user A cannot update or delete org B", async () => {
    await asUser(db, alice, async () => {
      expect(await affected("update public.organizations set name = 'hacked' where id = $1", [orgB])).toBe(0);
      await expect(db.query("delete from public.organizations where id = $1", [orgB])).rejects.toThrow(DENIED);
    });
    expect(await orgName(orgB)).toBe("Org B");
  });

  it("nobody can insert an organization directly", async () => {
    await expect(
      asUser(db, alice, () => db.query("insert into public.organizations (name) values ('Direct')")),
    ).rejects.toThrow(DENIED);
  });

  it("pm cannot update organization settings", async () => {
    await asUser(db, pm, async () => {
      expect(await select("select name from public.organizations")).toEqual([{ name: "Org A" }]);
      expect(await affected("update public.organizations set sales_tax_bp = 900 where id = $1", [orgA])).toBe(0);
    });
    expect(await select("select sales_tax_bp from public.organizations where id = $1", [orgA])).toEqual([{ sales_tax_bp: 0 }]);
  });

  it("owner and admin can update settings and updated_at moves", async () => {
    const before = (await db.query<{ updated_at: Date }>("select updated_at from public.organizations where id = $1", [orgA])).rows[0].updated_at;
    await asUser(db, alice, async () => {
      expect(await affected("update public.organizations set phone = '555-0100' where id = $1", [orgA])).toBe(1);
    });
    await asUser(db, admin, async () => {
      expect(await affected("update public.organizations set address = '1 Main St' where id = $1", [orgA])).toBe(1);
    });
    const after = (await db.query<{ updated_at: Date }>("select updated_at from public.organizations where id = $1", [orgA])).rows[0].updated_at;
    expect(after.getTime()).toBeGreaterThan(before.getTime());
  });

  it("owner cannot rewrite id or created_by", async () => {
    await asUser(db, alice, async () => {
      await expect(db.query("update public.organizations set created_by = $1 where id = $2", [bob, orgA])).rejects.toThrow(DENIED);
      await expect(db.query("update public.organizations set id = gen_random_uuid() where id = $1", [orgA])).rejects.toThrow(DENIED);
    });
  });
});

describe("memberships", () => {
  it("user A cannot insert membership into org B", async () => {
    await asUser(db, alice, async () => {
      await expect(addMember(alice, orgB, "owner")).rejects.toThrow(DENIED);
      await expect(addMember(pm, orgB, "field")).rejects.toThrow(DENIED);
    });
    expect(await select("select user_id from public.memberships where organization_id = $1", [orgB])).toEqual([{ user_id: bob }]);
  });

  it("user without a membership cannot join an organization", async () => {
    await expect(asUser(db, loner, () => addMember(loner, orgA, "field"))).rejects.toThrow(DENIED);
  });

  it("user A cannot update or delete memberships of org B", async () => {
    await asUser(db, alice, async () => {
      expect(await affected("update public.memberships set role = 'field' where organization_id = $1", [orgB])).toBe(0);
      expect(await affected("delete from public.memberships where organization_id = $1", [orgB])).toBe(0);
    });
    expect(await roleOf(bob, orgB)).toEqual([{ role: "owner" }]);
  });

  it("owner cannot move a membership into another organization or onto another user", async () => {
    await asUser(db, alice, async () => {
      await expect(db.query("update public.memberships set organization_id = $1 where user_id = $2", [orgB, alice])).rejects.toThrow(DENIED);
      await expect(db.query("update public.memberships set user_id = $1 where user_id = $2", [bob, pm])).rejects.toThrow(DENIED);
    });
  });

  it("pm sees colleagues but cannot add, change or remove members", async () => {
    await asUser(db, pm, async () => {
      expect(await select("select id from public.memberships")).toHaveLength(3);
      await expect(addMember(loner, orgA, "field")).rejects.toThrow(DENIED);
      expect(await affected("update public.memberships set role = 'owner' where user_id = $1", [pm])).toBe(0);
      expect(await affected("delete from public.memberships where user_id = $1", [alice])).toBe(0);
    });
    expect(await roleOf(pm, orgA)).toEqual([{ role: "pm" }]);
  });

  it("admin manages non-owners but cannot grant or touch the owner role", async () => {
    await asUser(db, admin, async () => {
      await addMember(loner, orgA, "field");
      expect(await affected("update public.memberships set role = 'accounting' where user_id = $1", [loner])).toBe(1);
      await expect(db.query("update public.memberships set role = 'owner' where user_id = $1", [admin])).rejects.toThrow(DENIED);
      await expect(db.query("update public.memberships set role = 'owner' where user_id = $1", [loner])).rejects.toThrow(DENIED);
      expect(await affected("update public.memberships set role = 'field' where user_id = $1", [alice])).toBe(0);
      expect(await affected("delete from public.memberships where user_id = $1", [alice])).toBe(0);
      expect(await affected("delete from public.memberships where user_id = $1", [loner])).toBe(1);
      await expect(addMember(loner, orgA, "owner")).rejects.toThrow(DENIED);
    });
    expect(await roleOf(alice, orgA)).toEqual([{ role: "owner" }]);
  });

  it("a removed member loses access immediately", async () => {
    const temp = await createUser(db, "temp@example.com");
    await asUser(db, alice, () => addMember(temp, orgA, "field"));
    expect(await asUser(db, temp, () => select("select id from public.organizations"))).toHaveLength(1);
    await asUser(db, alice, () => db.query("delete from public.memberships where user_id = $1", [temp]));
    expect(await asUser(db, temp, () => select("select id from public.organizations"))).toHaveLength(0);
  });
});

describe("profiles", () => {
  it("a profile is created for every new user and only its owner reads or edits it", async () => {
    await asUser(db, alice, async () => {
      expect(await select("select id, locale, must_change_password from public.profiles")).toEqual([
        { id: alice, locale: "en", must_change_password: false },
      ]);
      expect(await affected("update public.profiles set full_name = 'Alice', locale = 'pt-BR' where id = $1", [alice])).toBe(1);
      expect(await affected("update public.profiles set full_name = 'hacked' where id = $1", [bob])).toBe(0);
    });
    expect(await select("select full_name from public.profiles where id = $1", [bob])).toEqual([{ full_name: null }]);
  });

  it("a user cannot clear must_change_password or insert and delete profiles", async () => {
    await asUser(db, alice, async () => {
      await expect(db.query("update public.profiles set must_change_password = false")).rejects.toThrow(DENIED);
      await expect(db.query("insert into public.profiles (id) values ($1)", [bob])).rejects.toThrow(DENIED);
      await expect(db.query("delete from public.profiles")).rejects.toThrow(DENIED);
    });
    await asService(db, async () => {
      expect(await affected("update public.profiles set must_change_password = true where id = $1", [pm])).toBe(1);
    });
  });
});

describe("document numbers", () => {
  it("next_document_number returns INV-1001 then INV-1002", async () => {
    await asService(db, async () => {
      expect(await nextNumber(orgA, "invoice")).toBe("INV-1001");
      expect(await nextNumber(orgA, "invoice")).toBe("INV-1002");
      expect(await nextNumber(orgA, "estimate")).toBe("EST-1001");
      expect(await nextNumber(orgA, "proposal")).toBe("PRO-1001");
      expect(await nextNumber(orgA, "change_order")).toBe("CO-1001");
    });
  });

  it("counters are per organization", async () => {
    expect(await asService(db, () => nextNumber(orgB, "invoice"))).toBe("INV-1001");
  });

  it("rejects an unknown document kind", async () => {
    await expect(asService(db, () => nextNumber(orgA, "receipt"))).rejects.toThrow(/unknown document kind/i);
  });

  it("users cannot consume or rewrite numbers", async () => {
    await asUser(db, alice, async () => {
      await expect(nextNumber(orgA, "invoice")).rejects.toThrow(DENIED);
      await expect(nextNumber(orgB, "invoice")).rejects.toThrow(DENIED);
      await expect(db.query("update public.document_counters set next_value = 1 where organization_id = $1", [orgB])).rejects.toThrow(DENIED);
      await expect(db.query("insert into public.document_counters (organization_id, kind) values ($1, 'proposal')", [orgB])).rejects.toThrow(DENIED);
      await expect(db.query("delete from public.document_counters")).rejects.toThrow(DENIED);
    });
    await expect(asUser(db, loner, () => nextNumber(orgA, "invoice"))).rejects.toThrow(DENIED);
  });

  it("the server (service_role) can number documents", async () => {
    expect(await asService(db, () => nextNumber(orgB, "proposal"))).toBe("PRO-1001");
  });
});

describe("anonymous access", () => {
  it("anon sees nothing", async () => {
    await asAnon(db, async () => {
      for (const table of TABLES) {
        await expect(db.query(`select * from public.${table}`)).rejects.toThrow(DENIED);
      }
      await expect(db.query("select public.create_organization('x')")).rejects.toThrow(DENIED);
      await expect(nextNumber(orgA, "invoice")).rejects.toThrow(DENIED);
    });
  });

  it("anon still sees nothing if a table grant slips back in", async () => {
    await db.exec(`begin; grant select on ${TABLES.map((t) => `public.${t}`).join(", ")} to anon; set local role anon;`);
    try {
      for (const table of TABLES) {
        expect(await select(`select * from public.${table}`)).toHaveLength(0);
      }
    } finally {
      await db.exec("rollback");
    }
  });
});

// These guard every future migration, not only the tenancy one.
describe("schema-wide safety", () => {
  it("every public table has row level security enabled", async () => {
    expect(await select(`
      select relname from pg_class
      where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity
    `)).toEqual([]);
  });

  it("anon has no privilege on any public table or view", async () => {
    expect(await select(`
      select c.relname, p.priv
      from pg_class c, unnest(array['select','insert','update','delete','truncate']) as p(priv)
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
        and has_table_privilege('anon', c.oid, p.priv)
    `)).toEqual([]);
  });

  it("anon cannot execute any function in public or private", async () => {
    expect(await select(`
      select oid::regprocedure::text as fn from pg_proc
      where pronamespace::regnamespace::text in ('public', 'private')
        and has_function_privilege('anon', oid, 'execute')
    `)).toEqual([]);
  });

  it("every security definer function pins search_path", async () => {
    expect(await select(`
      select oid::regprocedure::text as fn from pg_proc
      where pronamespace::regnamespace::text in ('public', 'private') and prosecdef
        and not coalesce(proconfig, '{}') && array['search_path=""']
    `)).toEqual([]);
  });
});
