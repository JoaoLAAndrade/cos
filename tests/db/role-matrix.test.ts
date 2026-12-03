// The database must agree with CAPABILITIES (src/lib/auth/permissions.ts), role by role.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { APP_ROLES, type AppRole } from "../../src/lib/auth/members";
import { can } from "../../src/lib/auth/permissions";
import { asService, asUser, createTestDb, createUser } from "./harness";
import { SALES_TABLES, seedOrgWithRoles, type Seed } from "./role-matrix-helpers";

const DENIED = /permission denied|row-level security/i;

let db: PGlite;
let seed: Seed;

const rowsAs = <T = Record<string, unknown>>(role: AppRole, sql: string, params: unknown[] = []) =>
  asUser(db, seed.users[role], async () => (await db.query<T>(sql, params)).rows);

/** Rows changed by a statement, 0 when refused. Always rolled back. */
const attempt = (role: AppRole, [sql, params]: [string, unknown[]]) =>
  asUser(db, seed.users[role], async () => {
    await db.exec("begin");
    try {
      return { changed: (await db.query(sql, params)).affectedRows ?? 0, error: "" };
    } catch (e) {
      return { changed: 0, error: (e as Error).message };
    } finally {
      await db.exec("rollback");
    }
  });

beforeAll(async () => {
  db = await createTestDb();
  seed = await seedOrgWithRoles(db);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("role matrix: sales and finance tables", () => {
  for (const [table, rule] of Object.entries(SALES_TABLES)) {
    it(`${table}: read follows ${rule.read}`, async () => {
      for (const role of APP_ROLES) {
        const found = await rowsAs(role, `select * from public.${table} where organization_id = $1`, [seed.orgId]);
        expect(found.length > 0, `${role} reads ${table}`).toBe(can(role, rule.read));
      }
    });

    for (const op of ["insert", "update", "remove"] as const) {
      const write = rule[op];
      if (!write) continue;
      it(`${table}: ${op} follows ${write.cap}`, async () => {
        for (const role of APP_ROLES) {
          const { changed, error } = await attempt(role, write.run(seed));
          expect(changed > 0, `${role} ${op} ${table} ${error}`).toBe(can(role, write.cap));
        }
      });
    }
  }
});

describe("role matrix: named cases", () => {
  const count = async (role: AppRole, table: string) => (await rowsAs(role, `select id from public.${table}`)).length;

  it("pm reads no estimate_lines, invoices, payments, budget_lines, catalog_items", async () => {
    for (const table of ["estimate_lines", "invoices", "payments", "budget_lines", "catalog_items"]) {
      expect(await count("pm", table), table).toBe(0);
    }
    expect(await rowsAs("pm", "select * from public.job_contract_totals")).toHaveLength(0);
  });

  it("field reads jobs and contacts but no catalog", async () => {
    expect(await count("field", "jobs")).toBeGreaterThan(0);
    expect(await count("field", "contacts")).toBeGreaterThan(0);
    expect(await count("field", "catalog_items")).toBe(0);
    expect(await count("field", "cost_codes")).toBe(0);
  });

  it("accounting can insert payment, cannot update catalog price", async () => {
    expect((await attempt("accounting", SALES_TABLES.payments.insert!.run(seed))).changed).toBe(1);
    expect((await attempt("accounting", SALES_TABLES.catalog_items.update!.run(seed))).changed).toBe(0);
  });

  it("field cannot update jobs.status or deposit_bp", async () => {
    for (const set of ["status = 'lost'", "deposit_bp = 1"]) {
      expect((await attempt("field", [`update public.jobs set ${set} where id = $1`, [seed.jobId]])).changed).toBe(0);
    }
  });

  it("only whoever writes sales duplicates an estimate", async () => {
    for (const role of APP_ROLES) {
      const { error } = await attempt(role, ["select public.duplicate_estimate($1)", [seed.estimateId]]);
      if (can(role, "sales.write")) expect(error, role).toBe("");
      else expect(error, role).toMatch(DENIED);
    }
  });

  it("create_final_invoice follows invoices.write", async () => {
    for (const role of APP_ROLES) {
      const { error } = await attempt(role, ["select public.create_final_invoice($1, $2)", [seed.orgId, seed.jobId]]);
      // allowed roles get past the permission check and stop at the business rule
      expect(error, role).toMatch(can(role, "invoices.write") ? /finalExists/ : DENIED);
    }
  });

  it("signed documents and signatures in Storage are read with sales.read only", async () => {
    await asService(db, async () => {
      for (const bucket of ["documents", "signatures"]) {
        await db.query("insert into storage.objects (bucket_id, name) values ($1, $2)", [bucket, `${seed.orgId}/${seed.jobId}/x-${bucket}`]);
      }
    });
    for (const role of APP_ROLES) {
      const found = await rowsAs(role, "select name from storage.objects where bucket_id in ('documents', 'signatures')");
      expect(found.length, role).toBe(can(role, "sales.read") ? 2 : 0);
    }
  });
});

describe("cost RPCs", () => {
  it("pm cost RPC returns no price columns", async () => {
    const [line] = await rowsAs("pm", "select * from public.job_cost_budget($1)", [seed.jobId]);
    expect(Object.keys(line)).toEqual([
      "budget_line_id", "description", "cost_type", "cost_code_id", "qty", "unit", "unit_cost_cents", "cost_cents",
    ]);
    expect([Number(line.unit_cost_cents), Number(line.cost_cents)]).toEqual([100, 1000]);

    const items = await rowsAs("pm", "select * from public.catalog_cost_items()");
    expect(items.length).toBeGreaterThan(0);
    expect(Object.keys(items[0])).toEqual(["id", "name", "cost_type", "unit", "unit_cost_cents", "cost_code_id", "active"]);
  });

  it("field calling job_cost_budget gets error", async () => {
    await expect(rowsAs("field", "select * from public.job_cost_budget($1)", [seed.jobId])).rejects.toThrow(DENIED);
    await expect(rowsAs("field", "select * from public.catalog_cost_items()")).rejects.toThrow(DENIED);
  });

  it("every cost role calls them, and another company gets nothing", async () => {
    for (const role of APP_ROLES.filter((r) => can(r, "costing.cost"))) {
      expect(await rowsAs(role, "select * from public.job_cost_budget($1)", [seed.jobId]), role).toHaveLength(1);
    }
    const stranger = await createUser(db, "stranger@example.com");
    await asUser(db, stranger, () => db.query("select public.create_organization('Other')"));
    await expect(asUser(db, stranger, () => db.query("select * from public.job_cost_budget($1)", [seed.jobId]))).rejects.toThrow(DENIED);
    const own = await asUser(db, stranger, async () => (await db.query<{ id: string }>("select id from public.catalog_cost_items()")).rows);
    expect(own.map((i) => i.id)).not.toContain(seed.catalogItemId);
  });
});
