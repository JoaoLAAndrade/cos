import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { buildChangeOrderSnapshot, canonicalHash, type ChangeOrderSnapshot } from "../../src/lib/documents/snapshot";
import { generateToken, hashToken } from "../../src/lib/tokens";
import { asAnon, asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;
const FROZEN = /cannot be changed|only draft change orders/i;

let db: PGlite;
let alice: string; // owner of org A
let bob: string; // owner of org B
let orgA: string;
let orgB: string;

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;

const createOrg = (userId: string, name: string) =>
  asUser(db, userId, () => one("select public.create_organization($1) as id", [name]));
const createJob = (userId: string, org: string) =>
  asUser(db, userId, async () => {
    const customer = await one("insert into public.contacts (organization_id, name) values ($1, 'Client') returning id", [org]);
    return one("insert into public.jobs (organization_id, customer_id, name) values ($1, $2, 'Job') returning id", [org, customer]);
  });

/** A sold job: estimate plus budget of 157000, as accept_proposal leaves it. */
const soldJob = async (userId = alice, org = orgA) => {
  const job = await createJob(userId, org);
  await asService(db, async () => {
    const estimate = await one("insert into public.estimates (organization_id, job_id) values ($1, $2) returning id", [org, job]);
    await db.query("insert into public.budgets (organization_id, job_id, estimate_id, contract_total_cents) values ($1, $2, $3, 157000)", [org, job, estimate]);
    await db.query("update public.jobs set status = 'sold' where id = $1", [job]);
  });
  return job;
};

type LineSpec = [description: string, costType: string, cost: number, price: number, taxable: boolean];
const LINES: LineSpec[] = [
  ["Extra tile", "material", 30000, 40000, true],
  ["Extra labor", "labor", 15000, 20000, false],
];

const insertOrder = (org: string, job: string) =>
  one("insert into public.change_orders (organization_id, job_id, title, description) values ($1, $2, 'Bathroom', 'Add tile') returning id", [org, job]);

const insertLine = (org: string, order: string, [description, costType, cost, price, taxable]: LineSpec, sortOrder = 0) =>
  db.query(
    `insert into public.change_order_lines (organization_id, change_order_id, cost_type, description, unit, qty_mode,
       manual_qty, qty, unit_cost_cents, markup_bp, unit_price_cents, cost_cents, price_cents, taxable, sort_order)
     values ($1, $2, $3, $4, 'each', 'manual', 1, 1, $5, 0, $6, $5, $6, $7, $8)`,
    [org, order, costType, description, cost, price, taxable, sortOrder],
  );

const snapshotOf = (number: string, lines: LineSpec[]) =>
  buildChangeOrderSnapshot({
    org: { name: "Org", address: null, phone: null, license: null, logoPath: null },
    customer: { name: "Client", address: null, email: null, phone: null },
    job: { name: "Job", address: null },
    title: "Bathroom", description: "Add tile",
    lines: lines.map(([description, , cost, price, taxable], sortOrder) => ({
      description, qty: 1, unit: "each" as const, unitPriceCents: price, priceCents: price, costCents: cost, taxable, sortOrder,
    })),
    number, language: "en", issuedOn: "2026-12-02", validDays: 30, taxBp: 700, terms: null,
  });

const send = (order: string, s: ChangeOrderSnapshot, tokenHash: string, expiresIn = "30 days") =>
  db.query(
    `update public.change_orders set status = 'sent', snapshot = $2, document_hash = $3,
       public_token_hash = $4, expires_at = now() + $5::interval where id = $1`,
    [order, JSON.stringify(s), canonicalHash(s), tokenHash, expiresIn],
  );

const draft = async (o: { job?: string; lines?: LineSpec[] } = {}) => {
  const job = o.job ?? (await soldJob());
  const lines = o.lines ?? LINES;
  const order = await asUser(db, alice, async () => {
    const id = await insertOrder(orgA, job);
    for (const [sortOrder, line] of lines.entries()) await insertLine(orgA, id, line, sortOrder);
    return id;
  });
  const number = (await rows<{ number: string }>("select number from public.change_orders where id = $1", [order]))[0].number;
  return { job, order, number, snapshot: snapshotOf(number, lines) };
};

const sent = async (o: { job?: string; expiresIn?: string } = {}) => {
  const d = await draft(o);
  const token = generateToken();
  await asService(db, () => send(d.order, d.snapshot, hashToken(token), o.expiresIn));
  return { ...d, token, hash: hashToken(token) };
};

const call = (sql: string, params: unknown[]) =>
  asService(db, async () => (await rows<{ r: Record<string, string> }>(sql, params))[0].r);
const accept = (hash: string, name = "Jane Client") =>
  call("select public.accept_change_order($1, $2, 'signatures/co.png', '203.0.113.7', 'Safari') as r", [hash, name]);
const decline = (hash: string) =>
  call("select public.decline_change_order($1, 'Jane Client', 'Too expensive', '203.0.113.7', 'Safari') as r", [hash]);

const made = async (p: { job: string; order: string }) =>
  (
    await rows(
      `select (select count(*)::int from public.budget_lines where change_order_id = $2) as lines,
              (select count(*)::int from public.invoices where job_id = $1) as invoices,
              (select count(*)::int from public.signatures where document_id = $2) as signatures`,
      [p.job, p.order],
    )
  )[0];
const statusOf = async (order: string) =>
  (await rows<{ status: string }>("select status from public.change_orders where id = $1", [order]))[0].status;
const totals = (job: string) =>
  rows(
    `select job_id, original_cents::int as original, change_orders_cents::int as changes, revised_cents::int as revised
     from public.job_contract_totals where job_id = $1`,
    [job],
  );

beforeAll(async () => {
  db = await createTestDb();
  [alice, bob] = await Promise.all(["alice", "bob"].map((n) => createUser(db, `${n}@example.com`)));
  orgA = await createOrg(alice, "Org A");
  orgB = await createOrg(bob, "Org B");
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("change orders", () => {
  it("cannot create CO before job is sold", async () => {
    const lead = await createJob(alice, orgA);
    await asUser(db, alice, async () => {
      await expect(insertOrder(orgA, lead)).rejects.toThrow(/sold job with a budget/);
    });
    // sold but without a budget
    await asService(db, async () => {
      await db.query("update public.jobs set status = 'sold' where id = $1", [lead]);
      await expect(insertOrder(orgA, lead)).rejects.toThrow(/sold job with a budget/);
    });
    // budget but no longer open for changes
    const done = await soldJob();
    await asService(db, () => db.query("update public.jobs set status = 'complete' where id = $1", [done]));
    await asUser(db, alice, async () => {
      await expect(insertOrder(orgA, done)).rejects.toThrow(/sold job with a budget/);
    });
    const open = await soldJob();
    await asService(db, () => db.query("update public.jobs set status = 'in_progress' where id = $1", [open]));
    const p = await draft({ job: open });
    expect(p.number).toMatch(/^CO-\d+$/);
    expect(await statusOf(p.order)).toBe("draft");
  });

  it("accept_change_order adds budget lines and CO invoice", async () => {
    const p = await sent();
    const result = await accept(p.hash);
    expect(result.status).toBe("accepted");
    expect(await statusOf(p.order)).toBe("accepted");
    expect(
      await rows(
        `select l.description, l.cost_type, l.cost_cents::int as cost, l.price_cents::int as price
         from public.budget_lines l join public.budgets b on b.id = l.budget_id
         where l.change_order_id = $1 and b.job_id = $2 order by l.price_cents desc`,
        [p.order, p.job],
      ),
    ).toEqual([
      { description: "Extra tile", cost_type: "material", cost: 30000, price: 40000 },
      { description: "Extra labor", cost_type: "labor", cost: 15000, price: 20000 },
    ]);
    expect(
      await rows(
        `select job_id, kind, status, change_order_id, language, subtotal_cents::int as subtotal,
                tax_cents::int as tax, total_cents::int as total from public.invoices where id = $1`,
        [result.invoiceId],
      ),
    ).toEqual([
      { job_id: p.job, kind: "change_order", status: "draft", change_order_id: p.order, language: "en", subtotal: 60000, tax: 2800, total: 62800 },
    ]);
    expect(
      await rows("select description, amount_cents::int as amount from public.invoice_lines where invoice_id = $1 order by sort_order", [result.invoiceId]),
    ).toEqual([
      { description: "Extra tile", amount: 40000 },
      { description: "Extra labor", amount: 20000 },
    ]);
    expect(
      await rows("select document_type, action, signer_name, signature_path, document_hash from public.signatures where document_id = $1", [p.order]),
    ).toEqual([
      { document_type: "change_order", action: "accepted", signer_name: "Jane Client", signature_path: "signatures/co.png", document_hash: canonicalHash(p.snapshot) },
    ]);
  });

  it("idempotent", async () => {
    const p = await sent();
    expect((await accept(p.hash)).status).toBe("accepted");
    expect(await accept(p.hash)).toEqual({ status: "already_accepted" });
    expect(await decline(p.hash)).toEqual({ status: "invalid" });
    expect(await made(p)).toEqual({ lines: 2, invoices: 1, signatures: 1 });
  });

  it("rejects draft, expired, revoked, unknown token and closed job", async () => {
    const expired = await sent({ expiresIn: "-1 minute" });
    const revoked = await sent();
    await asService(db, () => db.query("update public.change_orders set status = 'revoked' where id = $1", [revoked.order]));
    const closed = await sent();
    await asService(db, () => db.query("update public.jobs set status = 'complete' where id = $1", [closed.job]));
    for (const p of [expired, revoked, closed]) {
      expect(await accept(p.hash)).toEqual({ status: "invalid" });
      expect(await made(p)).toEqual({ lines: 0, invoices: 0, signatures: 0 });
    }
    expect(await accept(hashToken(generateToken()))).toEqual({ status: "invalid" });
    const live = await sent();
    expect(await accept(live.token)).toEqual({ status: "invalid" });
  });

  it("a new link replaces the old one", async () => {
    const p = await sent();
    const next = hashToken(generateToken());
    await asService(db, () => db.query("update public.change_orders set public_token_hash = $2 where id = $1", [p.order, next]));
    expect(await accept(p.hash)).toEqual({ status: "invalid" });
    expect((await accept(next)).status).toBe("accepted");
  });

  it("decline_change_order records the reason and creates nothing", async () => {
    const p = await sent();
    expect(await decline(p.hash)).toEqual({ status: "declined" });
    expect(await decline(p.hash)).toEqual({ status: "already_declined" });
    expect(await accept(p.hash)).toEqual({ status: "invalid" });
    expect(await statusOf(p.order)).toBe("declined");
    expect(await made(p)).toEqual({ lines: 0, invoices: 0, signatures: 1 });
    expect(await rows("select action, decline_reason from public.signatures where document_id = $1", [p.order])).toEqual([
      { action: "declined", decline_reason: "Too expensive" },
    ]);
  });

  it("cannot be sent with a snapshot that does not match its lines", async () => {
    const d = await draft();
    const empty = await draft({ lines: [] });
    await asService(db, async () => {
      await expect(send(d.order, snapshotOf(d.number, [LINES[0]]), hashToken(generateToken()))).rejects.toThrow(/does not match/);
      await expect(send(empty.order, empty.snapshot, hashToken(generateToken()))).rejects.toThrow(/does not match/);
      await expect(db.query("update public.change_orders set status = 'sent' where id = $1", [d.order])).rejects.toThrow(/does not match|check constraint/);
    });
    expect(await statusOf(d.order)).toBe("draft");
  });

  it("same subtotal but edited description is rejected", async () => {
    const d = await draft();
    await asUser(db, alice, () => db.query("update public.change_order_lines set description = 'Cheaper tile' where change_order_id = $1 and sort_order = 0", [d.order]));
    await asService(db, async () => {
      await expect(send(d.order, d.snapshot, hashToken(generateToken()))).rejects.toThrow(/does not match/);
    });
    expect(await statusOf(d.order)).toBe("draft");
  });

  it("editing a CO line bumps change_orders.updated_at", async () => {
    const d = await draft();
    const stamp = async () =>
      (await rows<{ at: string }>("select updated_at::text as at from public.change_orders where id = $1", [d.order]))[0].at;
    const seen = new Set([await stamp()]);
    for (const sql of [
      "update public.change_order_lines set description = 'x' where change_order_id = $1 and sort_order = 0",
      "delete from public.change_order_lines where change_order_id = $1 and sort_order = 1",
    ]) {
      await asUser(db, alice, () => db.query(sql, [d.order]));
      seen.add(await stamp());
    }
    await asUser(db, alice, () => insertLine(orgA, d.order, LINES[1], 1));
    seen.add(await stamp());
    expect(seen.size).toBe(4);
  });

  it("a sent or signed change order is frozen, even for the server", async () => {
    const p = await sent();
    await asUser(db, alice, async () => {
      await expect(db.query("update public.change_order_lines set price_cents = 1 where change_order_id = $1", [p.order])).rejects.toThrow(FROZEN);
      await expect(db.query("delete from public.change_order_lines where change_order_id = $1", [p.order])).rejects.toThrow(FROZEN);
      await expect(db.query("update public.change_orders set title = 'x' where id = $1", [p.order])).rejects.toThrow(FROZEN);
    });
    await asService(db, async () => {
      for (const set of ["snapshot = '{}'", "status = 'draft'", `document_hash = '${"0".repeat(64)}'`]) {
        await expect(db.query(`update public.change_orders set ${set} where id = $1`, [p.order])).rejects.toThrow(/cannot be changed|check constraint/);
      }
    });
    await accept(p.hash);
    await asService(db, async () => {
      for (const set of ["status = 'revoked'", "expires_at = now() + interval '1 year'", "title = 'x'"]) {
        await expect(db.query(`update public.change_orders set ${set} where id = $1`, [p.order])).rejects.toThrow(FROZEN);
      }
      await db.query("update public.change_orders set signed_pdf_path = 'a.pdf' where id = $1", [p.order]);
      await expect(db.query("update public.change_orders set signed_pdf_path = 'b.pdf' where id = $1", [p.order])).rejects.toThrow(FROZEN);
      await expect(db.query("delete from public.change_orders where id = $1", [p.order])).rejects.toThrow(FROZEN);
    });
  });

  it("users delete a change order only while it is a draft", async () => {
    const remove = async (id: string) => (await db.query("delete from public.change_orders where id = $1", [id])).affectedRows ?? 0;
    const open = await sent();
    const revoked = await draft();
    await asService(db, () => db.query("update public.change_orders set status = 'revoked' where id = $1", [revoked.order]));
    for (const { order } of [open, revoked]) {
      expect(await asUser(db, alice, () => remove(order))).toBe(0);
      expect(await rows("select id from public.change_orders where id = $1", [order])).toHaveLength(1);
    }
    const mine = await draft();
    expect(await asUser(db, bob, () => remove(mine.order))).toBe(0);
    expect(await asUser(db, alice, () => remove(mine.order))).toBe(1);
  });

  it("users cannot send, decide or number a change order", async () => {
    const d = await draft();
    await asUser(db, alice, async () => {
      await expect(db.query("update public.change_orders set status = 'accepted' where id = $1", [d.order])).rejects.toThrow(DENIED);
      await expect(db.query("update public.change_orders set number = 'CO-1' where id = $1", [d.order])).rejects.toThrow(DENIED);
      await db.query("update public.change_orders set title = 'New title' where id = $1", [d.order]);
      await db.query("delete from public.change_orders where id = $1", [d.order]);
    });
    expect(await rows("select id from public.change_order_lines where change_order_id = $1", [d.order])).toEqual([]);
    const p = await sent();
    for (const run of [
      (sql: string) => asUser(db, alice, () => db.query(sql, [p.hash])),
      (sql: string) => asAnon(db, () => db.query(sql, [p.hash])),
    ]) {
      await expect(run("select public.accept_change_order($1, 'Jane', 'x', 'ip', 'ua')")).rejects.toThrow(DENIED);
      await expect(run("select public.decline_change_order($1, 'Jane', 'no', 'ip', 'ua')")).rejects.toThrow(DENIED);
    }
  });

  it("revised contract = budget.contract_total + accepted COs", async () => {
    const job = await soldJob();
    expect(await totals(job)).toEqual([{ job_id: job, original: 157000, changes: 0, revised: 157000 }]);
    const first = await sent({ job });
    const second = await sent({ job });
    const declined = await sent({ job });
    await sent({ job }); // still open
    await draft({ job });
    await accept(first.hash);
    await accept(second.hash);
    await decline(declined.hash);
    await asUser(db, alice, async () => {
      expect(await totals(job)).toEqual([{ job_id: job, original: 157000, changes: 125600, revised: 282600 }]);
    });
  });

  it("isolated per org", async () => {
    const p = await sent();
    await accept(p.hash);
    const jobB = await soldJob(bob, orgB);
    const open = await draft();
    await asUser(db, bob, async () => {
      for (const table of ["change_orders", "change_order_lines", "job_contract_totals"]) {
        expect(await rows(`select * from public.${table} where organization_id = $1`, [orgA])).toEqual([]);
      }
      await expect(insertOrder(orgA, p.job)).rejects.toThrow(/sold job|denied|row-level/i);
      // foreign job_id under his own organization
      await expect(insertOrder(orgB, p.job)).rejects.toThrow(/sold job|foreign key/i);
      await expect(insertLine(orgB, open.order, LINES[0])).rejects.toThrow(/foreign key/i);
      await expect(insertLine(orgA, open.order, LINES[0])).rejects.toThrow(DENIED);
    });
    // an invoice cannot point at a change order of another job
    await asService(db, async () => {
      await expect(
        db.query("insert into public.invoices (organization_id, job_id, kind, change_order_id) values ($1, $2, 'change_order', $3)", [orgB, jobB, p.order]),
      ).rejects.toThrow(/foreign key/i);
    });
    for (const table of ["change_orders", "change_order_lines", "job_contract_totals"]) {
      await expect(asAnon(db, () => db.query(`select * from public.${table}`))).rejects.toThrow(DENIED);
    }
  });
});
