import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { invoiceStatus } from "../../src/lib/invoicing/calc";
import { asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;
const CHECK = /check constraint/i;
const OVER = /exceeds the invoice balance/i;
const LOCKED = /only draft invoices/i;
const VOIDED = /void invoice/i;
const TABLES = ["budgets", "budget_lines", "invoices", "invoice_lines", "payments"];

let db: PGlite;
let alice: string; // owner of org A
let bob: string; // owner of org B
let field: string; // field in org A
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

// Users cannot write invoices or their lines: fixtures come from the server.
const addInvoice = (org: string, job: string, total = 1000, kind = "deposit") =>
  one(
    `insert into public.invoices (organization_id, job_id, kind, subtotal_cents, tax_cents, total_cents)
     values ($1, $2, $4, $3, 0, $3) returning id`,
    [org, job, total, kind],
  );
const addInvoiceLine = (org: string, invoice: string) =>
  one(
    `insert into public.invoice_lines (organization_id, invoice_id, description, qty, unit, unit_price_cents, amount_cents)
     values ($1, $2, 'Deposit', 1, 'each', 1000, 1000) returning id`,
    [org, invoice],
  );
const pay = (org: string, invoice: string, cents: number) =>
  one(
    "insert into public.payments (organization_id, invoice_id, amount_cents, method) values ($1, $2, $3, 'check') returning id",
    [org, invoice, cents],
  );
const setStatus = (invoice: string, status: string) =>
  asService(db, () => db.query("update public.invoices set status = $1 where id = $2", [status, invoice]));
const state = async (invoice: string) =>
  (
    await rows<{ status: string; paid: number }>(
      "select status, paid_cents::int as paid from public.invoices where id = $1",
      [invoice],
    )
  )[0];

const sentInvoice = async (total = 1000) => {
  const invoice = await asService(db, () => addInvoice(orgA, jobA, total));
  await setStatus(invoice, "sent");
  return invoice;
};

/** Budget of a job, created the way acceptance will: by the server. */
const addBudget = (org: string, job: string) =>
  asService(db, async () => {
    const estimate = await one(
      "insert into public.estimates (organization_id, job_id) values ($1, $2) returning id",
      [org, job],
    );
    const budget = await one(
      "insert into public.budgets (organization_id, job_id, estimate_id, contract_total_cents) values ($1, $2, $3, 157000) returning id",
      [org, job, estimate],
    );
    const line = await one(
      `insert into public.budget_lines (organization_id, budget_id, cost_type, description, qty, unit, cost_cents, price_cents)
       values ($1, $2, 'labor', 'LVP install', 330, 'sqft', 66000, 99000) returning id`,
      [org, budget],
    );
    return { estimate, budget, line };
  });

beforeAll(async () => {
  db = await createTestDb();
  [alice, bob, field] = await Promise.all(["alice", "bob", "field"].map((n) => createUser(db, `${n}@example.com`)));
  orgA = await createOrg(alice, "Org A");
  orgB = await createOrg(bob, "Org B");
  await asUser(db, alice, () =>
    db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, 'field')", [field, orgA]),
  );
  jobA = await createJob(alice, orgA);
  jobB = await createJob(bob, orgB);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("finance", () => {
  it("invoice number uses INV counter and starts as an unpaid English draft", async () => {
    const owner = await createUser(db, "numbered@example.com");
    const org = await createOrg(owner, "Numbered");
    const job = await createJob(owner, org);
    await asService(db, async () => {
      const first = await addInvoice(org, job);
      const second = await addInvoice(org, job);
      expect(
        await rows(
          "select number, status, language, paid_cents::int as paid from public.invoices where id in ($1, $2) order by number",
          [first, second],
        ),
      ).toEqual([
        { number: "INV-1001", status: "draft", language: "en", paid: 0 },
        { number: "INV-1002", status: "draft", language: "en", paid: 0 },
      ]);
    });
  });

  it("users cannot write number, status or paid_cents", async () => {
    const id = await asService(db, () => addInvoice(orgA, jobA));
    await asUser(db, alice, async () => {
      for (const [column, value] of [["number", "INV-1"], ["status", "paid"], ["paid_cents", "5"], ["public_token_hash", "x"]]) {
        await expect(db.query(`update public.invoices set ${column} = $1 where id = $2`, [value, id])).rejects.toThrow(DENIED);
        await expect(
          db.query(
            `insert into public.invoices (organization_id, job_id, kind, subtotal_cents, tax_cents, total_cents, ${column})
             values ($1, $2, 'final', 10, 0, 10, $3)`,
            [orgA, jobA, value],
          ),
        ).rejects.toThrow(DENIED);
      }
    });
  });

  it("payment updates paid_cents and status", async () => {
    const invoice = await sentInvoice();
    expect(await state(invoice)).toEqual({ status: "sent", paid: 0 });
    const first = await asUser(db, field, () => pay(orgA, invoice, 400));
    expect(await state(invoice)).toEqual({ status: "partially_paid", paid: 400 });
    const second = await asUser(db, field, () => pay(orgA, invoice, 600));
    expect(await state(invoice)).toEqual({ status: "paid", paid: 1000 });
    await asUser(db, alice, () => db.query("delete from public.payments where id = $1", [second]));
    expect(await state(invoice)).toEqual({ status: "partially_paid", paid: 400 });
    await asUser(db, alice, () => db.query("delete from public.payments where id = $1", [first]));
    expect(await state(invoice)).toEqual({ status: "sent", paid: 0 });
  });

  it("a draft that was paid and unpaid goes back to draft", async () => {
    const invoice = await asService(db, () => addInvoice(orgA, jobA));
    const payment = await asUser(db, alice, () => pay(orgA, invoice, 400));
    expect(await state(invoice)).toEqual({ status: "partially_paid", paid: 400 });
    await asUser(db, alice, () => db.query("delete from public.payments where id = $1", [payment]));
    expect(await state(invoice)).toEqual({ status: "draft", paid: 0 });
  });

  it("database status matches invoiceStatus from the lib", async () => {
    for (const sent of [false, true]) {
      for (const paid of [0, 400, 1000]) {
        for (const voided of [false, true]) {
          const invoice = await asService(db, () => addInvoice(orgA, jobA));
          if (sent) await setStatus(invoice, "sent");
          if (paid) await asUser(db, alice, () => pay(orgA, invoice, paid));
          if (voided) await setStatus(invoice, "void");
          expect((await state(invoice)).status).toBe(invoiceStatus({ totalCents: 1000, paidCents: paid, voided, sent }));
        }
      }
    }
  });

  it("payment over balance raises", async () => {
    const invoice = await sentInvoice();
    await asUser(db, alice, async () => {
      await expect(pay(orgA, invoice, 1001)).rejects.toThrow(OVER);
      await pay(orgA, invoice, 900);
      await expect(pay(orgA, invoice, 101)).rejects.toThrow(OVER);
    });
    // not even server code overpays, by inserting or by editing a payment
    await asService(db, async () => {
      await expect(pay(orgA, invoice, 101)).rejects.toThrow(OVER);
      await expect(db.query("update public.payments set amount_cents = 1001 where invoice_id = $1", [invoice])).rejects.toThrow(OVER);
    });
    expect(await state(invoice)).toEqual({ status: "partially_paid", paid: 900 });
  });

  it("zero payment rejected by check", async () => {
    const invoice = await sentInvoice();
    await asUser(db, alice, async () => {
      await expect(pay(orgA, invoice, 0)).rejects.toThrow(CHECK);
      await expect(pay(orgA, invoice, -5)).rejects.toThrow(CHECK);
    });
    expect(await state(invoice)).toEqual({ status: "sent", paid: 0 });
  });

  it("void invoice takes no payment", async () => {
    const invoice = await sentInvoice();
    await setStatus(invoice, "void");
    await asUser(db, alice, async () => {
      await expect(pay(orgA, invoice, 100)).rejects.toThrow(VOIDED);
    });
    expect(await state(invoice)).toEqual({ status: "void", paid: 0 });
  });

  it("server moving a payment recalculates both invoices", async () => {
    const from = await sentInvoice();
    const to = await sentInvoice();
    const payment = await asUser(db, alice, () => pay(orgA, from, 1000));
    await asService(db, () => db.query("update public.payments set invoice_id = $1 where id = $2", [to, payment]));
    expect(await state(from)).toEqual({ status: "sent", paid: 0 });
    expect(await state(to)).toEqual({ status: "paid", paid: 1000 });
  });

  it("only owner/admin delete payments and users never edit them", async () => {
    const invoice = await sentInvoice();
    const payment = await asUser(db, alice, () => pay(orgA, invoice, 100));
    await asUser(db, field, async () => {
      expect(await affected("delete from public.payments where id = $1", [payment])).toBe(0);
    });
    await asUser(db, alice, async () => {
      await expect(db.query("update public.payments set amount_cents = 1 where id = $1", [payment])).rejects.toThrow(DENIED);
    });
    expect(await state(invoice)).toEqual({ status: "partially_paid", paid: 100 });
  });

  it("only draft invoices can change or be deleted", async () => {
    const { invoice, line } = await asService(db, async () => {
      const id = await addInvoice(orgA, jobA);
      return { invoice: id, line: await addInvoiceLine(orgA, id) };
    });
    await setStatus(invoice, "sent");
    const dates = () => db.query("update public.invoices set due_date = '2027-01-01' where id = $1", [invoice]);
    const money = [
      () => addInvoiceLine(orgA, invoice),
      () => db.query("update public.invoice_lines set amount_cents = 1 where id = $1", [line]),
      () => db.query("delete from public.invoice_lines where id = $1", [line]),
      () => db.query("update public.invoices set total_cents = 2000, subtotal_cents = 2000 where id = $1", [invoice]),
    ];
    await asUser(db, alice, async () => {
      for (const attempt of money) await expect(attempt()).rejects.toThrow(DENIED);
      await expect(dates()).rejects.toThrow(LOCKED);
      expect(await affected("delete from public.invoices where id = $1", [invoice])).toBe(0);
    });
    await asService(db, async () => {
      for (const attempt of [...money, dates]) await expect(attempt()).rejects.toThrow(LOCKED);
    });
  });

  it("owner/admin delete a draft final invoice with its lines, unless it holds a payment", async () => {
    const [jobX, jobY] = [await createJob(alice, orgA), await createJob(alice, orgA)];
    const [empty, paid] = await asService(db, async () => {
      const a = await addInvoice(orgA, jobX, 1000, "final");
      await addInvoiceLine(orgA, a);
      return [a, await addInvoice(orgA, jobY, 1000, "final")];
    });
    await asUser(db, field, async () => {
      expect(await affected("delete from public.invoices where id = $1", [empty])).toBe(0);
    });
    await asUser(db, alice, async () => {
      expect(await affected("delete from public.invoices where id = $1", [empty])).toBe(1);
      expect(await rows("select id from public.invoice_lines where invoice_id = $1", [empty])).toEqual([]);
      await pay(orgA, paid, 100);
      expect(await affected("delete from public.invoices where id = $1", [paid])).toBe(0);
    });
    await asService(db, async () => {
      await expect(db.query("delete from public.invoices where id = $1", [paid])).rejects.toThrow(/foreign key/i);
    });
  });

  it("invoice totals must add up and never be negative", async () => {
    const id = await asService(db, () => addInvoice(orgA, jobA));
    await asService(db, async () => {
      for (const set of ["total_cents = 999", "tax_cents = -1, total_cents = 999", "subtotal_cents = -1, total_cents = -1"]) {
        await expect(db.query(`update public.invoices set ${set} where id = $1`, [id])).rejects.toThrow(CHECK);
      }
    });
    // a total can never drop below what was already paid
    await asUser(db, alice, () => pay(orgA, id, 500));
    await asService(db, async () => {
      await expect(db.query("update public.invoices set paid_cents = 1001 where id = $1", [id])).rejects.toThrow(CHECK);
    });
  });

  it("budget is written by the server only; members edit notes", async () => {
    const job = await createJob(alice, orgA);
    const { estimate, budget, line } = await addBudget(orgA, job);
    await asUser(db, alice, async () => {
      await expect(
        db.query("insert into public.budgets (organization_id, job_id, estimate_id, contract_total_cents) values ($1, $2, $3, 1)", [orgA, job, estimate]),
      ).rejects.toThrow(DENIED);
      await expect(db.query("update public.budgets set contract_total_cents = 1 where id = $1", [budget])).rejects.toThrow(DENIED);
      await expect(db.query("delete from public.budgets where id = $1", [budget])).rejects.toThrow(DENIED);
      await expect(db.query("update public.budget_lines set price_cents = 1 where id = $1", [line])).rejects.toThrow(DENIED);
      await expect(db.query("delete from public.budget_lines where id = $1", [line])).rejects.toThrow(DENIED);
      expect(await affected("update public.budget_lines set notes = 'check subfloor' where id = $1", [line])).toBe(1);
    });
    // one budget per job
    await expect(addBudget(orgA, job)).rejects.toThrow(/unique constraint/i);
  });

  it("finance isolated per org", async () => {
    const job = await createJob(alice, orgA);
    const { estimate, budget, line } = await addBudget(orgA, job);
    const invoice = await sentInvoice();
    const draft = await asService(db, () => addInvoice(orgA, jobA));
    await asService(db, () => addInvoiceLine(orgA, draft));
    const payment = await asUser(db, alice, () => pay(orgA, invoice, 100));
    const own = await asService(db, () => addInvoice(orgB, jobB));
    await asUser(db, bob, async () => {
      for (const table of TABLES) {
        expect(await rows(`select id from public.${table} where organization_id = $1`, [orgA])).toEqual([]);
      }
      expect(await affected("update public.budget_lines set notes = 'x' where id = $1", [line])).toBe(0);
      expect(await affected("update public.invoices set due_date = '2027-01-01' where id = $1", [draft])).toBe(0);
      expect(await affected("delete from public.payments where id = $1", [payment])).toBe(0);
      await expect(addInvoice(orgA, jobA)).rejects.toThrow(DENIED);
      await expect(addInvoiceLine(orgA, draft)).rejects.toThrow(DENIED);
      await expect(pay(orgA, invoice, 1)).rejects.toThrow(DENIED);
      // own organization_id, someone else's parent
      await expect(pay(orgB, invoice, 1)).rejects.toThrow(/foreign key/i);
      expect(own).toBeTruthy();
    });
    expect(await state(invoice)).toEqual({ status: "partially_paid", paid: 100 });
    // the server cannot link across organizations either
    await asService(db, async () => {
      await expect(addInvoice(orgB, jobA)).rejects.toThrow(/foreign key/i);
      await expect(addInvoiceLine(orgB, draft)).rejects.toThrow(/foreign key/i);
      await expect(
        db.query("insert into public.budgets (organization_id, job_id, estimate_id, contract_total_cents) values ($1, $2, $3, 1)", [orgB, jobB, estimate]),
      ).rejects.toThrow(/foreign key/i);
      await expect(
        db.query(
          `insert into public.budget_lines (organization_id, budget_id, cost_type, description, qty, unit, cost_cents, price_cents)
           values ($1, $2, 'labor', 'x', 1, 'each', 1, 1)`,
          [orgB, budget],
        ),
      ).rejects.toThrow(/foreign key/i);
    });
  });
});
