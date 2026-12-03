import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;
const LOCKED = /only draft estimates/i;

let db: PGlite;
let alice: string; // owner of org A
let bob: string; // owner of org B
let field: string; // field in org A
let both: string; // admin in org A and org B
let orgA: string;
let orgB: string;
let jobA: string;
let jobB: string;

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows;
const affected = async (sql: string, params: unknown[] = []) =>
  (await db.query(sql, params)).affectedRows ?? 0;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;

const createOrg = (userId: string, name: string) =>
  asUser(db, userId, () => one("select public.create_organization($1) as id", [name]));
const createJob = async (userId: string, org: string) =>
  asUser(db, userId, async () => {
    const customer = await one(
      "insert into public.contacts (organization_id, name) values ($1, 'Client') returning id",
      [org],
    );
    return one("insert into public.jobs (organization_id, customer_id, name) values ($1, $2, 'Job') returning id", [
      org,
      customer,
    ]);
  });
const addEstimate = (org: string, job: string) =>
  one("insert into public.estimates (organization_id, job_id) values ($1, $2) returning id", [org, job]);
const addArea = (org: string, estimate: string, name = "Living Room") =>
  one(
    `insert into public.estimate_areas (organization_id, estimate_id, name, length_ft, width_ft, sqft)
     values ($1, $2, $3, 20, 15, null) returning id`,
    [org, estimate, name],
  );
const addLine = (org: string, estimate: string, area: string | null = null, description = "LVP install") =>
  one(
    `insert into public.estimate_lines (
       organization_id, estimate_id, area_id, cost_type, description, unit, qty_mode,
       qty, unit_cost_cents, markup_bp, unit_price_cents, cost_cents, price_cents, taxable)
     values ($1, $2, $3, 'labor', $4, 'sqft', 'area_with_waste', 330, 200, 5000, 300, 66000, 99000, false)
     returning id`,
    [org, estimate, area, description],
  );
const setStatus = (estimate: string, status: string) =>
  asService(db, () => db.query("update public.estimates set status = $1 where id = $2", [status, estimate]));
const duplicate = (estimate: string) => one("select public.duplicate_estimate($1) as id", [estimate]);

/** An estimate of org A with one area, one line inside it and one loose line. */
const filledEstimate = () =>
  asUser(db, alice, async () => {
    const estimate = await addEstimate(orgA, jobA);
    const area = await addArea(orgA, estimate);
    const line = await addLine(orgA, estimate, area);
    await addLine(orgA, estimate, null, "Haul away");
    return { estimate, area, line };
  });

const snapshot = (estimate: string) =>
  rows(
    `select a.name as area, a.length_ft::float8, a.width_ft::float8, a.sqft::float8, a.waste_bp,
            l.description, l.cost_type, l.unit, l.qty_mode, l.qty::float8, l.unit_cost_cents::int,
            l.markup_bp, l.unit_price_cents::int, l.cost_cents::int, l.price_cents::int, l.taxable
       from public.estimate_lines l
       left join public.estimate_areas a on a.id = l.area_id
      where l.estimate_id = $1
      order by l.description`,
    [estimate],
  );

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
  jobA = await createJob(alice, orgA);
  jobB = await createJob(bob, orgB);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("estimates", () => {
  it("estimate number uses EST counter", async () => {
    const owner = await createUser(db, "numbered@example.com");
    const org = await createOrg(owner, "Numbered");
    const job = await createJob(owner, org);
    await asUser(db, owner, async () => {
      const first = await addEstimate(org, job);
      const second = await addEstimate(org, job);
      expect(
        await rows("select number, version, status from public.estimates where id in ($1, $2) order by number", [
          first,
          second,
        ]),
      ).toEqual([
        { number: "EST-1001", version: 1, status: "draft" },
        { number: "EST-1002", version: 1, status: "draft" },
      ]);
    });
  });

  it("users cannot choose number, version or status", async () => {
    await asUser(db, alice, async () => {
      const id = await addEstimate(orgA, jobA);
      for (const [column, value] of [["number", "EST-1"], ["version", "9"], ["status", "approved"]]) {
        await expect(
          db.query(`insert into public.estimates (organization_id, job_id, ${column}) values ($1, $2, $3)`, [orgA, jobA, value]),
        ).rejects.toThrow(DENIED);
        await expect(db.query(`update public.estimates set ${column} = $1 where id = $2`, [value, id])).rejects.toThrow(DENIED);
      }
      expect(await affected("update public.estimates set notes = 'ok' where id = $1", [id])).toBe(1);
    });
  });

  it("duplicate_estimate copies areas and lines with version 2", async () => {
    const { estimate, area } = await filledEstimate();
    await setStatus(estimate, "approved");
    await asUser(db, alice, async () => {
      const copy = await duplicate(estimate);
      const [source] = await rows<{ number: string }>("select number from public.estimates where id = $1", [estimate]);
      expect(await rows("select number, version, status, job_id, created_by from public.estimates where id = $1", [copy])).toEqual([
        { number: source.number, version: 2, status: "draft", job_id: jobA, created_by: alice },
      ]);
      expect(await snapshot(copy)).toEqual(await snapshot(estimate));
      expect(await snapshot(copy)).toHaveLength(2);
      // the copied line points at the copied area, not at the original one
      const links = await rows<{ area_id: string; owner: string }>(
        `select l.area_id, a.estimate_id as owner from public.estimate_lines l
           join public.estimate_areas a on a.id = l.area_id where l.estimate_id = $1`,
        [copy],
      );
      expect(links).toHaveLength(1);
      expect(links[0].owner).toBe(copy);
      expect(links[0].area_id).not.toBe(area);
      // copying the old version again never reuses a version number
      const third = await duplicate(estimate);
      expect(await rows("select version from public.estimates where id = $1", [third])).toEqual([{ version: 3 }]);
    });
  });

  it("duplicate_estimate refuses another organization's estimate", async () => {
    const { estimate } = await filledEstimate();
    await asUser(db, bob, async () => {
      await expect(duplicate(estimate)).rejects.toThrow(DENIED);
    });
  });

  it("cannot edit lines of approved estimate", async () => {
    for (const status of ["sent", "approved", "rejected"]) {
      const { estimate, area, line } = await filledEstimate();
      await setStatus(estimate, status);
      const attempts = () => [
        () => addLine(orgA, estimate),
        () => db.query("update public.estimate_lines set price_cents = 1 where id = $1", [line]),
        () => db.query("delete from public.estimate_lines where id = $1", [line]),
        () => addArea(orgA, estimate),
        () => db.query("update public.estimate_areas set waste_bp = 0 where id = $1", [area]),
        () => db.query("delete from public.estimate_areas where id = $1", [area]),
      ];
      await asUser(db, alice, async () => {
        for (const attempt of attempts()) await expect(attempt()).rejects.toThrow(LOCKED);
        expect(await affected("delete from public.estimates where id = $1", [estimate])).toBe(0);
      });
      // not even server code rewrites a locked estimate
      await asService(db, async () => {
        for (const attempt of attempts()) await expect(attempt()).rejects.toThrow(LOCKED);
      });
    }
  });

  it("deleting area sets lines area_id null", async () => {
    const { estimate, area, line } = await filledEstimate();
    await asUser(db, alice, async () => {
      expect(await affected("delete from public.estimate_areas where id = $1", [area])).toBe(1);
      expect(await rows("select area_id, estimate_id, organization_id from public.estimate_lines where id = $1", [line])).toEqual([
        { area_id: null, estimate_id: estimate, organization_id: orgA },
      ]);
    });
  });

  it("only owner/admin delete a draft estimate, with its areas and lines", async () => {
    const { estimate } = await filledEstimate();
    await asUser(db, field, async () => {
      expect(await affected("delete from public.estimates where id = $1", [estimate])).toBe(0);
    });
    await asUser(db, alice, async () => {
      expect(await affected("delete from public.estimates where id = $1", [estimate])).toBe(1);
      expect(await rows("select id from public.estimate_lines where estimate_id = $1", [estimate])).toEqual([]);
      expect(await rows("select id from public.estimate_areas where estimate_id = $1", [estimate])).toEqual([]);
    });
  });

  it("lines isolated per org", async () => {
    const { estimate, area, line } = await filledEstimate();
    const own = await asUser(db, bob, () => addEstimate(orgB, jobB));
    await asUser(db, bob, async () => {
      for (const table of ["estimates", "estimate_areas", "estimate_lines"]) {
        expect(await rows(`select id from public.${table} where organization_id = $1`, [orgA])).toEqual([]);
      }
      expect(await affected("update public.estimate_lines set price_cents = 1 where id = $1", [line])).toBe(0);
      expect(await affected("delete from public.estimate_lines where id = $1", [line])).toBe(0);
      await expect(addEstimate(orgA, jobA)).rejects.toThrow(DENIED);
      await expect(addArea(orgA, estimate)).rejects.toThrow(DENIED);
      await expect(addLine(orgA, estimate)).rejects.toThrow(DENIED);
      // own organization_id, someone else's parent
      await expect(addEstimate(orgB, jobA)).rejects.toThrow(/foreign key/i);
      await expect(addArea(orgB, estimate)).rejects.toThrow(/foreign key/i);
      await expect(addLine(orgB, estimate)).rejects.toThrow(/foreign key/i);
      await expect(addLine(orgB, own, area)).rejects.toThrow(/foreign key/i);
    });
    // even a member of both orgs cannot link across them
    const codeA = await asUser(db, both, () =>
      one("select id from public.cost_codes where organization_id = $1 limit 1", [orgA]),
    );
    const itemA = await asUser(db, both, () =>
      one("select id from public.catalog_items where organization_id = $1 limit 1", [orgA]),
    );
    await asUser(db, both, async () => {
      const ownLine = await addLine(orgB, own);
      for (const [column, id] of [["cost_code_id", codeA], ["catalog_item_id", itemA], ["area_id", area]]) {
        await expect(db.query(`update public.estimate_lines set ${column} = $1 where id = $2`, [id, ownLine])).rejects.toThrow(/foreign key/i);
      }
    });
  });

  it("a line cannot use an area of another estimate", async () => {
    const first = await filledEstimate();
    const second = await filledEstimate();
    await asUser(db, alice, async () => {
      await expect(addLine(orgA, second.estimate, first.area)).rejects.toThrow(/foreign key/i);
    });
  });

  it("negative dimensions, quantities and money are rejected", async () => {
    const { area, line } = await filledEstimate();
    await asUser(db, alice, async () => {
      for (const set of ["length_ft = -1", "width_ft = -1", "sqft = -1", "waste_bp = -1"]) {
        await expect(db.query(`update public.estimate_areas set ${set} where id = $1`, [area])).rejects.toThrow(/check constraint/i);
      }
      for (const set of ["manual_qty = -1", "qty = -1", "unit_cost_cents = -1", "markup_bp = -1", "unit_price_cents = -1", "cost_cents = -1", "price_cents = -1", "qty_mode = 'guess'"]) {
        await expect(db.query(`update public.estimate_lines set ${set} where id = $1`, [line])).rejects.toThrow(/check constraint/i);
      }
    });
  });
});
