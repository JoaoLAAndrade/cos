import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { canonicalHash } from "../../src/lib/documents/snapshot";
import { poLineAmount } from "../../src/lib/purchasing/rules";
import { buildPurchaseOrderSnapshot, type PurchaseOrderSnapshot } from "../../src/lib/purchasing/snapshot";
import { asAnon, asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;
const FROZEN = /only draft purchase orders|cannot be changed/;

let db: PGlite;
let owner: string;
let pm: string;
let field: string;
let accounting: string;
let outsider: string; // owner of another org
let org: string;
let job: string;
let otherJob: string;
let sub: string;
let vendor: string;
let client: string;
let budgetLine: string;
let otherBudgetLine: string;

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;
const changed = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).affectedRows ?? 0;

const newPo = (by = pm, contact = sub, kind = "work_order") =>
  asUser(db, by, () =>
    one("insert into public.purchase_orders (organization_id, job_id, contact_id, kind, scope) values ($1, $2, $3, $4, 'Set the tile') returning id", [org, job, contact, kind]),
  );
const addLine = (po: string, by = pm, qty = 2.5, unitCost = 101, line: string | null = null) =>
  asUser(db, by, () =>
    one(
      `insert into public.purchase_order_lines (organization_id, purchase_order_id, budget_line_id, cost_type, description, qty, unit, unit_cost_cents, amount_cents)
       values ($1, $2, $3, 'subcontractor', 'Tile "labor"', $4, 'sqft', $5, $6) returning id`,
      [org, po, line, qty, unitCost, poLineAmount(qty, unitCost)],
    ),
  );

async function snapshotOf(po: string): Promise<PurchaseOrderSnapshot> {
  const [row] = await rows<{ number: string; kind: "work_order"; language: "en"; scope: string; name: string }>(
    "select p.number, p.kind, p.language, p.scope, c.name from public.purchase_orders p join public.contacts c on c.id = p.contact_id where p.id = $1",
    [po],
  );
  const lines = await rows<{ description: string; qty: string; unit: "sqft"; unit_cost_cents: number; amount_cents: number; sort_order: number }>(
    "select description, qty, unit, unit_cost_cents, amount_cents, sort_order from public.purchase_order_lines where purchase_order_id = $1 order by sort_order, created_at, id",
    [po],
  );
  return buildPurchaseOrderSnapshot({
    org: { name: "A", address: null, phone: null, license: null, logoPath: null },
    vendor: { name: row.name, address: null, email: null, phone: null },
    job: { name: "Job", address: null },
    number: row.number,
    kind: row.kind,
    language: row.language,
    issuedOn: "2026-12-03",
    scope: row.scope,
    lines: lines.map((l) => ({
      description: l.description, qty: Number(l.qty), unit: l.unit,
      unitCostCents: Number(l.unit_cost_cents), amountCents: Number(l.amount_cents), sortOrder: l.sort_order,
    })),
  });
}

const send = (po: string, s: unknown, by = pm, hash = canonicalHash(s)) =>
  asUser(db, by, () => db.query("select public.send_purchase_order($1, $2, $3)", [po, JSON.stringify(s), hash]));

async function sentPo(contact = sub) {
  const po = await newPo(pm, contact);
  await addLine(po);
  await send(po, await snapshotOf(po));
  return po;
}

const decide = async (sql: string, params: unknown[]) =>
  asService(db, async () => (await rows<{ r: { status: string } }>(sql, params))[0].r.status);
const accept = (po: string, contact = sub) =>
  decide("select public.accept_purchase_order($1, $2, 'Ana Lima', $3, '1.2.3.4', 'test') as r", [po, contact, `${org}/${job}/po-${po}.png`]);
const decline = (po: string, contact = sub) =>
  decide("select public.decline_purchase_order($1, $2, 'Ana Lima', 'Too busy', '1.2.3.4', 'test') as r", [po, contact]);

const poRow = async (po: string) => (await rows("select status, accepted_by_name, document_hash from public.purchase_orders where id = $1", [po]))[0];
const signatures = (po: string) => rows("select action, signer_name, document_type, document_hash, contact_id from (select s.*, p.contact_id from public.signatures s join public.purchase_orders p on p.id = s.document_id) s where document_id = $1", [po]);
const setStatus = (po: string, status: string, by = pm) =>
  asUser(db, by, () => changed("update public.purchase_orders set status = $2 where id = $1", [po, status]));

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
    sub = await contact("sub", "Ana Tile");
    vendor = await contact("vendor", "Depot");
    client = await contact("customer", "Client");
    const newJob = () => one("insert into public.jobs (organization_id, customer_id, name, status) values ($1, $2, 'Job', 'sold') returning id", [org, client]);
    job = await newJob();
    otherJob = await newJob();
    const line = async (inJob: string) => {
      const estimate = await one("insert into public.estimates (organization_id, job_id) values ($1, $2) returning id", [org, inJob]);
      const budget = await one("insert into public.budgets (organization_id, job_id, estimate_id, contract_total_cents) values ($1, $2, $3, 0) returning id", [org, inJob, estimate]);
      return one("insert into public.budget_lines (organization_id, budget_id, cost_type, description, qty, unit, cost_cents, price_cents) values ($1, $2, 'labor', 'L', 1, 'each', 100, 200) returning id", [org, budget]);
    };
    budgetLine = await line(job);
    otherBudgetLine = await line(otherJob);
  });
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("purchase orders", () => {
  it("numbers purchase orders and work orders in one PO sequence", async () => {
    const [a, b] = [await newPo(pm, sub, "work_order"), await newPo(owner, vendor, "purchase_order")];
    const numbers = await rows<{ number: string; status: string }>("select number, status from public.purchase_orders where id in ($1, $2) order by number", [a, b]);
    expect(numbers).toEqual([{ number: "PO-1001", status: "draft" }, { number: "PO-1002", status: "draft" }]);
  });

  it("only owner, admin and pm write; accounting reads; field sees nothing", async () => {
    const po = await newPo();
    await addLine(po);
    for (const by of [field, accounting, outsider]) {
      await expect(newPo(by)).rejects.toThrow(DENIED);
      await expect(addLine(po, by)).rejects.toThrow(DENIED);
    }
    const seen = (by: string) => asUser(db, by, async () => (await rows("select id from public.purchase_orders where id = $1", [po])).length);
    expect([await seen(accounting), await seen(field), await seen(outsider)]).toEqual([1, 0, 0]);
    await expect(asAnon(db, () => rows("select id from public.purchase_orders"))).rejects.toThrow(DENIED);
  });

  it("goes to a sub or a vendor only", async () => {
    await expect(newPo(pm, client)).rejects.toThrow(/sub or a vendor/);
  });

  it("a line amount is quantity times unit cost", async () => {
    const po = await newPo();
    await expect(
      asUser(db, pm, () => db.query("insert into public.purchase_order_lines (organization_id, purchase_order_id, cost_type, description, qty, unit, unit_cost_cents, amount_cents) values ($1, $2, 'labor', 'x', 2, 'each', 100, 201)", [org, po])),
    ).rejects.toThrow(/check constraint/);
  });

  it("a budget line of another job is refused", async () => {
    const po = await newPo();
    await addLine(po, pm, 1, 100, budgetLine);
    await expect(addLine(po, pm, 1, 100, otherBudgetLine)).rejects.toThrow(/budget line of another job/);
  });

  it("a user cannot write number, snapshot or acceptance", async () => {
    const po = await newPo();
    for (const set of ["number = 'PO-9'", "snapshot = '{}'", "document_hash = null", "accepted_by_name = 'x'", "issued_on = '2026-01-01'", "job_id = job_id"]) {
      await expect(asUser(db, owner, () => db.query(`update public.purchase_orders set ${set} where id = $1`, [po])), set).rejects.toThrow(DENIED);
    }
    for (const status of ["sent", "accepted", "declined", "closed"]) {
      await expect(setStatus(po, status, owner), status).rejects.toThrow(/check constraint|cannot be changed|permission denied/);
    }
  });
});

describe("send_purchase_order", () => {
  it("freezes the snapshot and marks the order sent", async () => {
    const po = await newPo();
    await addLine(po);
    const s = await snapshotOf(po);
    await send(po, s);
    expect(await poRow(po)).toMatchObject({ status: "sent", document_hash: canonicalHash(s) });
    expect(await rows("select issued_on::text as d from public.purchase_orders where id = $1", [po])).toEqual([{ d: "2026-12-03" }]);
  });

  it("refuses a snapshot that does not say what the database says", async () => {
    const po = await newPo();
    await addLine(po);
    const s = await snapshotOf(po);
    const wrong: unknown[] = [
      { ...s, totalCents: s.totalCents + 1 },
      { ...s, lines: [{ ...s.lines[0], description: "Other" }] },
      { ...s, lines: [{ ...s.lines[0], unitCostCents: 1 }] },
      { ...s, lines: [...s.lines, s.lines[0]] },
      { ...s, lines: [{ ...s.lines[0], priceCents: 9 }] },
      { ...s, number: "PO-1" },
      { ...s, kind: "purchase_order" },
      { ...s, scope: "Something else" },
      { ...s, vendor: { ...s.vendor, name: "Somebody" } },
    ];
    for (const bad of wrong) await expect(send(po, bad), JSON.stringify(bad)).rejects.toThrow(/does not match/);
    expect(await poRow(po)).toMatchObject({ status: "draft" });
  });

  it("refuses an order with no lines, a second send and other roles", async () => {
    const empty = await newPo();
    await expect(send(empty, await snapshotOf(empty))).rejects.toThrow(/does not match/);
    const po = await newPo();
    await addLine(po);
    const s = await snapshotOf(po);
    for (const by of [field, accounting, outsider]) await expect(send(po, s, by)).rejects.toThrow(DENIED);
    await send(po, s);
    await expect(send(po, s)).rejects.toThrow(/only draft/);
    await expect(asService(db, () => db.query("select public.send_purchase_order($1, $2, $3)", [po, "{}", "a".repeat(64)]))).rejects.toThrow(DENIED);
  });

  it("lines frozen after send", async () => {
    const po = await newPo();
    const line = await addLine(po);
    const draft = await newPo();
    await send(po, await snapshotOf(po));
    await expect(addLine(po)).rejects.toThrow(FROZEN);
    await expect(asUser(db, pm, () => db.query("update public.purchase_order_lines set description = 'x' where id = $1", [line]))).rejects.toThrow(FROZEN);
    await expect(asUser(db, pm, () => db.query("update public.purchase_order_lines set purchase_order_id = $2 where id = $1", [line, draft]))).rejects.toThrow(DENIED);
    await expect(asUser(db, owner, () => db.query("delete from public.purchase_order_lines where id = $1", [line]))).rejects.toThrow(FROZEN);
    await expect(asService(db, () => db.query("delete from public.purchase_order_lines where id = $1", [line]))).rejects.toThrow(FROZEN);
    await expect(asUser(db, owner, () => db.query("update public.purchase_orders set scope = 'x' where id = $1", [po]))).rejects.toThrow(FROZEN);
    await expect(asUser(db, owner, () => db.query("update public.purchase_orders set contact_id = $2 where id = $1", [po, vendor]))).rejects.toThrow(FROZEN);
  });

  it("only a draft is deleted; a sent order is voided", async () => {
    const draft = await newPo();
    await addLine(draft);
    expect(await asUser(db, pm, () => changed("delete from public.purchase_orders where id = $1", [draft]))).toBe(1);
    const po = await sentPo();
    expect(await asUser(db, owner, () => changed("delete from public.purchase_orders where id = $1", [po]))).toBe(0);
    expect(await setStatus(po, "void")).toBe(1);
    await expect(setStatus(po, "closed")).rejects.toThrow(/cannot be changed/);
    expect(await accept(po)).toBe("invalid");
  });
});

describe("accept and decline", () => {
  it("accept_purchase_order is idempotent", async () => {
    const po = await sentPo();
    expect(await accept(po)).toBe("accepted");
    expect(await accept(po)).toBe("already_accepted");
    expect(await poRow(po)).toMatchObject({ status: "accepted", accepted_by_name: "Ana Lima" });
    const [row] = await rows<{ document_hash: string }>("select document_hash from public.purchase_orders where id = $1", [po]);
    expect(await signatures(po)).toEqual([{ action: "accepted", signer_name: "Ana Lima", document_type: "purchase_order", document_hash: row.document_hash, contact_id: sub }]);
    expect(await decline(po)).toBe("invalid");
    expect(await setStatus(po, "closed")).toBe(1);
  });

  it("accept with other contact id is invalid", async () => {
    const po = await sentPo();
    expect(await accept(po, vendor)).toBe("invalid");
    expect(await decline(po, vendor)).toBe("invalid");
    expect(await poRow(po)).toMatchObject({ status: "sent" });
    expect(await signatures(po)).toEqual([]);
    await accept(po);
    expect(await accept(po, vendor)).toBe("invalid");
  });

  it("a draft or unknown order is invalid", async () => {
    expect(await accept(await newPo())).toBe("invalid");
    expect(await accept(crypto.randomUUID())).toBe("invalid");
  });

  it("decline records the reason once", async () => {
    const po = await sentPo();
    expect(await decline(po)).toBe("declined");
    expect(await decline(po)).toBe("already_declined");
    expect(await accept(po)).toBe("invalid");
    expect(await rows("select decline_reason from public.signatures where document_id = $1", [po])).toEqual([{ decline_reason: "Too busy" }]);
  });

  it("a signed-in user never marks a sent order accepted or declined", async () => {
    const po = await sentPo();
    for (const status of ["accepted", "declined"]) await expect(setStatus(po, status, owner), status).rejects.toThrow(DENIED);
  });

  it("no user calls them", async () => {
    const po = await sentPo();
    await expect(asUser(db, owner, () => db.query("select public.accept_purchase_order($1, $2, 'Ana', 'p', null, null)", [po, sub]))).rejects.toThrow(DENIED);
    await expect(asUser(db, owner, () => db.query("select public.decline_purchase_order($1, $2, 'Ana', null, null, null)", [po, sub]))).rejects.toThrow(DENIED);
  });

  it("pm reads the signature of a purchase order, field does not", async () => {
    const po = await sentPo();
    await accept(po);
    const seen = (by: string) => asUser(db, by, async () => (await rows("select id from public.signatures where document_id = $1", [po])).length);
    expect([await seen(pm), await seen(accounting), await seen(field), await seen(outsider)]).toEqual([1, 1, 0, 0]);
  });
});
