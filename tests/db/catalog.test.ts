import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { SEED_CATALOG_ITEMS, SEED_COST_CODES } from "@/lib/catalog/seed-data";
import { asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;

let db: PGlite;
let alice: string; // owner of org A
let bob: string; // owner of org B
let field: string; // field in org A
let both: string; // admin in org A and org B
let orgA: string;
let orgB: string;

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows;
const affected = async (sql: string, params: unknown[] = []) =>
  (await db.query(sql, params)).affectedRows ?? 0;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;
const count = async (table: "cost_codes" | "catalog_items", org: string) =>
  (await rows<{ n: number }>(`select count(*)::int as n from public.${table} where organization_id = $1`, [org]))[0].n;

const createOrg = (userId: string, name: string) =>
  asUser(db, userId, () => one("select public.create_organization($1) as id", [name]));
const addItem = (org: string, name: string, type = "material", costCode: string | null = null) =>
  one(
    "insert into public.catalog_items (organization_id, name, cost_type, unit, cost_code_id) values ($1, $2, $3, 'sqft', $4) returning id",
    [org, name, type, costCode],
  );
const codeId = (org: string, code: string) =>
  one("select id from public.cost_codes where organization_id = $1 and code = $2", [org, code]);

beforeAll(async () => {
  db = await createTestDb();
  [alice, bob, field, both] = await Promise.all(
    ["alice", "bob", "field", "both"].map((n) => createUser(db, `${n}@example.com`)),
  );
  orgA = await createOrg(alice, "Org A");
  orgB = await createOrg(bob, "Org B");
  const addMember = (user: string, org: string, role = "admin") =>
    db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, $3)", [user, org, role]);
  await asUser(db, alice, async () => {
    await addMember(field, orgA, "field");
    await addMember(both, orgA);
  });
  await asUser(db, bob, () => addMember(both, orgB));
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("organization defaults", () => {
  it("new org gets 7 cost codes and 9 catalog items", async () => {
    const owner = await createUser(db, "fresh@example.com");
    const org = await createOrg(owner, "Fresh");
    expect(await count("cost_codes", org)).toBe(7);
    expect(await count("catalog_items", org)).toBe(9);
  });

  it("seeded rows match seed-data.ts", async () => {
    const codes = await rows("select code, name from public.cost_codes where organization_id = $1 order by code", [orgB]);
    expect(codes).toEqual([...SEED_COST_CODES].sort((a, b) => a.code.localeCompare(b.code)));

    const items = await rows(
      `select i.name, i.description, i.cost_type as "costType", i.unit,
              i.unit_cost_cents::int as "unitCostCents", i.markup_bp as "markupBp",
              c.code as "costCode", i.taxable,
              i.coverage_sqft_per_unit::float8 as "coverageSqftPerUnit", i.active, i.created_by
         from public.catalog_items i
         join public.cost_codes c on c.id = i.cost_code_id
        where i.organization_id = $1
        order by i.name collate "C"`,
      [orgB],
    );
    const expected = SEED_CATALOG_ITEMS.map((item) => ({
      ...item,
      taxable: item.costType === "material",
      active: true,
      created_by: bob,
    })).sort((a, b) => (a.name < b.name ? -1 : 1));
    expect(items).toEqual(expected);
  });

  it("every example item is marked to be edited", () => {
    for (const item of SEED_CATALOG_ITEMS) expect(item.name).toMatch(/^EDIT · /);
  });

  it("seeding again changes nothing, even after the examples were edited", async () => {
    const owner = await createUser(db, "edited@example.com");
    const org = await createOrg(owner, "Edited");
    await asUser(db, owner, () =>
      db.query("update public.catalog_items set name = 'My ' || name where organization_id = $1", [org]),
    );
    await asService(db, () => db.query("select public.seed_organization_defaults($1)", [org]));
    expect(await count("cost_codes", org)).toBe(7);
    expect(await count("catalog_items", org)).toBe(9);
  });

  it("signed-in users cannot run the seed function", async () => {
    await asUser(db, alice, async () => {
      for (const org of [orgA, orgB]) {
        await expect(db.query("select public.seed_organization_defaults($1)", [org])).rejects.toThrow(DENIED);
      }
    });
  });
});

describe("catalog", () => {
  it("taxable defaults true only for material", async () => {
    await asUser(db, alice, async () => {
      for (const type of ["material", "labor", "subcontractor", "equipment", "other"]) {
        const id = await addItem(orgA, `Default ${type}`, type);
        expect(await rows("select taxable, active, unit_cost_cents::int as cost, markup_bp from public.catalog_items where id = $1", [id])).toEqual([
          { taxable: type === "material", active: true, cost: 0, markup_bp: 0 },
        ]);
      }
      // an explicit choice wins over the default
      expect(
        await rows("insert into public.catalog_items (organization_id, name, cost_type, unit, taxable) values ($1, 'Exempt', 'material', 'each', false) returning taxable", [orgA]),
      ).toEqual([{ taxable: false }]);
    });
  });

  it("markup_bp >= 0 and unit_cost_cents >= 0, coverage > 0", async () => {
    await asUser(db, alice, async () => {
      const id = await addItem(orgA, "Checked");
      for (const set of ["markup_bp = -1", "unit_cost_cents = -1", "coverage_sqft_per_unit = 0"]) {
        await expect(db.query(`update public.catalog_items set ${set} where id = $1`, [id])).rejects.toThrow(/check constraint/i);
      }
    });
  });

  it("catalog isolated per org", async () => {
    const itemB = await asUser(db, bob, () => addItem(orgB, "Secret"));
    const codeB = await asUser(db, bob, () => codeId(orgB, "09-300"));
    await asUser(db, alice, async () => {
      expect(await count("catalog_items", orgB)).toBe(0);
      expect(await count("cost_codes", orgB)).toBe(0);
      await expect(addItem(orgB, "Intruder")).rejects.toThrow(DENIED);
      await expect(db.query("insert into public.cost_codes (organization_id, code, name) values ($1, '99-999', 'x')", [orgB])).rejects.toThrow(DENIED);
      expect(await affected("update public.catalog_items set name = 'hacked' where id = $1", [itemB])).toBe(0);
      expect(await affected("delete from public.catalog_items where id = $1", [itemB])).toBe(0);
      expect(await affected("update public.cost_codes set name = 'hacked' where id = $1", [codeB])).toBe(0);
    });
    // even a member of both orgs cannot link across them or move a record
    await asUser(db, both, async () => {
      await expect(addItem(orgA, "Cross", "material", codeB)).rejects.toThrow(/foreign key/i);
      await expect(db.query("update public.catalog_items set organization_id = $1 where id = $2", [orgA, itemB])).rejects.toThrow(DENIED);
    });
  });

  it("field neither writes nor deletes catalog items", async () => {
    const id = await asUser(db, alice, () => addItem(orgA, "Temp"));
    await asUser(db, field, async () => {
      await expect(addItem(orgA, "Nope")).rejects.toThrow(DENIED);
      expect(await affected("update public.catalog_items set active = false where id = $1", [id])).toBe(0);
      expect(await affected("delete from public.catalog_items where id = $1", [id])).toBe(0);
    });
    await asUser(db, alice, async () => {
      expect(await affected("delete from public.catalog_items where id = $1", [id])).toBe(1);
    });
  });

  it("cost code is unique per org and cannot be deleted while in use", async () => {
    await asUser(db, alice, async () => {
      await expect(db.query("insert into public.cost_codes (organization_id, code, name) values ($1, '09-300', 'Dup')", [orgA])).rejects.toThrow(/unique/i);
      await expect(db.query("delete from public.cost_codes where id = $1", [await codeId(orgA, "09-300")])).rejects.toThrow(/foreign key/i);
    });
  });
});
