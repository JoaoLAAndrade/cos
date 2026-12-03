import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asService, asUser, createTestDb, createUser } from "./harness";

let db: PGlite;
let alice: string; // owner of org A
let field: string; // field in org A
let org: string;
let job: string;

const one = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0].id;
const finalInvoice = () =>
  one(
    `insert into public.invoices (organization_id, job_id, kind, subtotal_cents, tax_cents, total_cents)
     values ($1, $2, 'final', 1000, 0, 1000) returning id`,
    [org, job],
  );
const instructions = async () =>
  (await db.query<{ v: string | null }>("select payment_instructions as v from public.organizations where id = $1", [org])).rows[0].v;

beforeAll(async () => {
  db = await createTestDb();
  alice = await createUser(db, "alice@example.com");
  field = await createUser(db, "field@example.com");
  org = await asUser(db, alice, () => one("select public.create_organization('A') as id"));
  await asService(db, () => db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, 'field')", [field, org]));
  job = await asUser(db, alice, async () => {
    const customer = await one("insert into public.contacts (organization_id, name) values ($1, 'C') returning id", [org]);
    return one("insert into public.jobs (organization_id, customer_id, name) values ($1, $2, 'J') returning id", [org, customer]);
  });
});

afterAll(() => db.close());

describe("invoices screens schema", () => {
  it("only a manager writes the payment instructions", async () => {
    const update = (text: string) => db.query("update public.organizations set payment_instructions = $1 where id = $2", [text, org]);
    await asUser(db, alice, () => update("Zelle: pay@example.com"));
    await asUser(db, field, () => update("changed"));
    expect(await instructions()).toBe("Zelle: pay@example.com");
  });

  it("sending a draft that already has money keeps it sent after the payment is deleted", async () => {
    const invoice = await asUser(db, alice, () =>
      one("insert into public.invoices (organization_id, job_id, kind, subtotal_cents, tax_cents, total_cents) values ($1, $2, 'deposit', 1000, 0, 1000) returning id", [org, job]),
    );
    const status = async () => (await db.query<{ status: string }>("select status from public.invoices where id = $1", [invoice])).rows[0].status;
    const payment = await asUser(db, alice, () =>
      one("insert into public.payments (organization_id, invoice_id, amount_cents, method) values ($1, $2, 400, 'cash') returning id", [org, invoice]),
    );
    await asService(db, () => db.query("update public.invoices set status = 'sent' where id = $1", [invoice]));
    expect(await status()).toBe("partially_paid");
    await asUser(db, alice, () => db.query("delete from public.payments where id = $1", [payment]));
    expect(await status()).toBe("sent");
  });

  it("a job has one open final invoice; a voided one can be replaced", async () => {
    const first = await asUser(db, alice, finalInvoice);
    await asUser(db, alice, async () => {
      await expect(finalInvoice()).rejects.toThrow(/invoices_one_open_final_idx/);
    });
    await asService(db, () => db.query("update public.invoices set status = 'void' where id = $1", [first]));
    await expect(asUser(db, alice, finalInvoice)).resolves.toBeTruthy();
  });
});
