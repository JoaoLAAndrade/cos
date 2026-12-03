// Portal links of subs and vendors (spec §7.6). The portal actions run for real
// against the test database; only the network edges (Supabase client, request
// headers) are replaced.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { generateToken, hashToken } from "../../src/lib/tokens";
import { asAnon, asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;

let db: PGlite;
const uploads: string[] = [];

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Map([["x-real-ip", "9.8.7.6"], ["user-agent", "vitest"]]) }));
vi.mock("../../src/lib/supabase/admin", () => ({ createAdminSupabase: () => admin() }));

/** The service role client, as far as the portal actions use it. */
function admin() {
  const run = async <T>(sql: string, params: unknown[]) => asService(db, async () => (await db.query<T>(sql, params)).rows);
  return {
    async rpc(name: string, args: Record<string, unknown>) {
      const names = Object.keys(args);
      try {
        const [row] = await run<{ r: unknown }>(`select public.${name}(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")}) as r`, Object.values(args));
        return { data: row.r, error: null };
      } catch (e) {
        return { data: null, error: { message: (e as Error).message } };
      }
    },
    from(table: string) {
      const where: string[] = [];
      const params: unknown[] = [];
      const query = {
        select: () => query,
        eq(column: string, value: unknown) {
          where.push(`${column} = $${params.push(value)}`);
          return query;
        },
        in(column: string, values: unknown[]) {
          where.push(`${column}::text = any($${params.push(values)})`);
          return query;
        },
        async maybeSingle() {
          const found = await run(`select * from public.${table} where ${where.join(" and ")}`, params);
          return { data: found[0] ?? null, error: null };
        },
      };
      return query;
    },
    storage: {
      from: () => ({
        upload: async (path: string) => (uploads.push(path), { error: null }),
        remove: async (paths: string[]) => (paths.forEach((p) => uploads.splice(uploads.indexOf(p), 1)), { error: null }),
      }),
    },
  };
}

let owner: string, pm: string, field: string, accounting: string, outsider: string;
let org: string, job: string, subA: string, subB: string, vendor: string, customer: string;
let poA: string, poB: string;

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;

const issue = (contact: string, by = pm, token = generateToken()) =>
  asUser(db, by, async () => {
    const [row] = await rows<{ at: Date }>("select public.issue_portal_link($1, $2) as at", [contact, hashToken(token)]);
    return { token, expiresAt: new Date(row.at) };
  });
const resolve = (token: string) =>
  asService(db, async () =>
    (await rows<{ r: { orgId: string; contactId: string; linkId: string } | null }>("select public.resolve_portal_link($1) as r", [hashToken(token)]))[0].r,
  );
const links = (contact: string) =>
  rows<{ revoked: boolean }>("select revoked_at is not null as revoked from public.vendor_portal_links where contact_id = $1 order by created_at, revoked", [contact]);

const sentPo = (contact: string) =>
  asService(db, async () => {
    const po = await one("insert into public.purchase_orders (organization_id, job_id, contact_id) values ($1, $2, $3) returning id", [org, job, contact]);
    await db.query(
      "update public.purchase_orders set status = 'sent', snapshot = '{}', document_hash = $2, issued_on = '2026-12-03' where id = $1",
      [po, "a".repeat(64)],
    );
    return po;
  });

beforeAll(async () => {
  db = await createTestDb();
  [owner, pm, field, accounting, outsider] = await Promise.all(
    ["owner", "pm", "field", "accounting", "outsider"].map((n) => createUser(db, `${n}@example.com`)),
  );
  org = await asUser(db, owner, () => one("select public.create_organization('A') as id"));
  await asUser(db, outsider, () => one("select public.create_organization('B') as id"));
  await asService(db, async () => {
    for (const [user, role] of [[pm, "pm"], [field, "field"], [accounting, "accounting"]]) {
      await db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, $3)", [user, org, role]);
    }
    const contact = (type: string, name: string) => one("insert into public.contacts (organization_id, type, name) values ($1, $2, $3) returning id", [org, type, name]);
    subA = await contact("sub", "Sub A");
    subB = await contact("sub", "Sub B");
    vendor = await contact("vendor", "Depot");
    customer = await contact("customer", "Client");
    job = await one("insert into public.jobs (organization_id, customer_id, name, status) values ($1, $2, 'Job', 'sold') returning id", [org, customer]);
  });
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("vendor portal links", () => {
  it("issue_portal_link revokes previous", async () => {
    const first = await issue(subA);
    const second = await issue(subA);
    expect(await resolve(first.token)).toBeNull();
    expect(await resolve(second.token)).toMatchObject({ orgId: org, contactId: subA });
    expect((await links(subA)).map((l) => l.revoked)).toContain(false);
    expect((await links(subA)).filter((l) => !l.revoked)).toHaveLength(1);
    const days = (second.expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
  });

  it("pm can issue, field cannot", async () => {
    for (const by of [owner, pm, accounting]) await expect(issue(vendor, by)).resolves.toBeTruthy();
    for (const by of [field, outsider]) await expect(issue(vendor, by)).rejects.toThrow(DENIED);
    await expect(asAnon(db, () => db.query("select public.issue_portal_link($1, $2)", [vendor, "b".repeat(64)]))).rejects.toThrow(DENIED);
  });

  it("goes to a sub or a vendor only", async () => {
    await expect(issue(customer)).rejects.toThrow(/sub or a vendor/);
  });

  it("users never read the hash and never write the table", async () => {
    await issue(subB);
    const seen = (by: string) => asUser(db, by, async () => (await rows("select id, expires_at from public.vendor_portal_links")).length);
    expect(await seen(pm)).toBeGreaterThan(0);
    expect([await seen(field), await seen(outsider)]).toEqual([0, 0]);
    for (const sql of [
      "select token_hash from public.vendor_portal_links",
      "update public.vendor_portal_links set revoked_at = null",
      "delete from public.vendor_portal_links",
      `insert into public.vendor_portal_links (organization_id, contact_id, token_hash, expires_at) values ('${org}', '${subB}', '${"c".repeat(64)}', now())`,
    ]) {
      await expect(asUser(db, owner, () => db.query(sql)), sql).rejects.toThrow(DENIED);
    }
  });

  it("only the server resolves a link; unknown, revoked, expired and retyped contacts give nothing", async () => {
    const { token } = await issue(subB);
    for (const by of [owner, outsider]) {
      await expect(asUser(db, by, () => db.query("select public.resolve_portal_link($1)", [hashToken(token)]))).rejects.toThrow(DENIED);
    }
    await expect(asAnon(db, () => db.query("select public.resolve_portal_link($1)", [hashToken(token)]))).rejects.toThrow(DENIED);
    expect(await resolve(generateToken())).toBeNull();
    expect(await resolve(token)).toMatchObject({ contactId: subB });
    expect(await rows("select 1 from public.vendor_portal_links where token_hash = $1 and last_used_at is not null", [hashToken(token)])).toHaveLength(1);

    await asService(db, () => db.query("update public.vendor_portal_links set expires_at = now() - interval '1 second' where token_hash = $1", [hashToken(token)]));
    expect(await resolve(token)).toBeNull();

    const next = await issue(subB);
    for (const by of [field, outsider]) {
      await expect(asUser(db, by, () => db.query("select public.revoke_portal_link($1)", [subB]))).rejects.toThrow(DENIED);
    }
    await asUser(db, accounting, () => db.query("select public.revoke_portal_link($1)", [subB]));
    expect(await resolve(next.token)).toBeNull();

    const retyped = await issue(vendor);
    await asService(db, () => db.query("update public.contacts set type = 'customer' where id = $1", [vendor]));
    expect(await resolve(retyped.token)).toBeNull();
    await asService(db, () => db.query("update public.contacts set type = 'vendor' where id = $1", [vendor]));
  });
});

describe("portal actions", () => {
  // 100+ bytes that start like a PNG
  const signaturePng = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(120)]).toString("base64")}`;
  const accept = { signerName: "Ana Lima", signaturePng, consent: true };
  const state = async (po: string) => ({
    status: (await rows<{ status: string }>("select status from public.purchase_orders where id = $1", [po]))[0].status,
    signatures: (await rows("select 1 from public.signatures where document_id = $1", [po])).length,
  });
  const actions = () => import("../../src/app/v/[token]/actions");

  beforeEach(async () => {
    uploads.length = 0;
    poA = await sentPo(subA);
    poB = await sentPo(subB);
  });

  it("portal action rejects foreign purchase order id", async () => {
    const { token } = await issue(subA);
    const { acceptPortalOrderAction, declinePortalOrderAction } = await actions();
    expect(await acceptPortalOrderAction(token, poB, accept)).toEqual({ ok: false, error: "invalidLink" });
    expect(await declinePortalOrderAction(token, poB, { signerName: "Ana Lima", reason: "" })).toEqual({ ok: false, error: "invalidLink" });
    expect(await acceptPortalOrderAction(token, "not-an-id", accept)).toEqual({ ok: false, error: "invalidLink" });
    expect(await state(poB)).toEqual({ status: "sent", signatures: 0 });
    expect(uploads).toEqual([]);
  });

  it("accepts an own order once, with the visitor's address", async () => {
    const { token } = await issue(subA);
    const { acceptPortalOrderAction } = await actions();
    expect(await acceptPortalOrderAction(token, poA, accept)).toEqual({ ok: true });
    expect(await state(poA)).toEqual({ status: "accepted", signatures: 1 });
    expect(await rows("select ip, user_agent from public.signatures where document_id = $1", [poA])).toEqual([{ ip: "9.8.7.6", user_agent: "vitest" }]);
    expect(await acceptPortalOrderAction(token, poA, accept)).toEqual({ ok: false, error: "alreadyAccepted" });
    expect(uploads).toHaveLength(1);
  });

  it("declines an own order", async () => {
    const { token } = await issue(subA);
    const { declinePortalOrderAction } = await actions();
    expect(await declinePortalOrderAction(token, poA, { signerName: "Ana Lima", reason: "Busy" })).toEqual({ ok: true });
    expect(await state(poA)).toEqual({ status: "declined", signatures: 1 });
  });

  it("a revoked or made-up token does nothing", async () => {
    const { token } = await issue(subA);
    await issue(subA);
    const { acceptPortalOrderAction } = await actions();
    for (const bad of [token, generateToken(), "x"]) {
      expect(await acceptPortalOrderAction(bad, poA, accept)).toEqual({ ok: false, error: "invalidLink" });
    }
    expect(await state(poA)).toEqual({ status: "sent", signatures: 0 });
    expect(uploads).toEqual([]);
  });
});
