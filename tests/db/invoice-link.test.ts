import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asService, asUser, createTestDb, createUser } from "./harness";

let db: PGlite;
let owner: string;
let org: string;
let job: string;

const one = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0].id;

beforeAll(async () => {
  db = await createTestDb();
  owner = await createUser(db, "alice@example.com");
  org = await asUser(db, owner, () => one("select public.create_organization('A') as id"));
  job = await asUser(db, owner, async () => {
    const customer = await one("insert into public.contacts (organization_id, name) values ($1, 'C') returning id", [org]);
    return one("insert into public.jobs (organization_id, customer_id, name) values ($1, $2, 'J') returning id", [org, customer]);
  });
});

afterAll(() => db.close());

/** Days left on the link, or null when it does not expire. */
const daysLeft = async (invoice: string) =>
  (
    await db.query<{ days: number | null }>(
      "select round(extract(epoch from token_expires_at - now()) / 86400)::int as days from public.invoices where id = $1",
      [invoice],
    )
  ).rows[0].days;

const sentInvoice = () =>
  asService(db, () =>
    one(
      `insert into public.invoices (organization_id, job_id, kind, status, subtotal_cents, tax_cents, total_cents)
       values ($1, $2, 'deposit', 'sent', 1000, 0, 1000) returning id`,
      [org, job],
    ),
  );

const pay = (invoice: string, cents: number) =>
  asUser(db, owner, () =>
    one("insert into public.payments (organization_id, invoice_id, amount_cents, method) values ($1, $2, $3, 'cash') returning id", [org, invoice, cents]),
  );

describe("invoice public link expiry", () => {
  it("paid invoice link expires in 90 days", async () => {
    const invoice = await sentInvoice();
    await pay(invoice, 400);
    expect(await daysLeft(invoice)).toBeNull();
    const rest = await pay(invoice, 600);
    expect(await daysLeft(invoice)).toBe(90);
    // A balance is open again: the client must be able to see it.
    await asUser(db, owner, () => db.query("delete from public.payments where id = $1", [rest]));
    expect(await daysLeft(invoice)).toBeNull();
  });

  it("a new link of a paid invoice keeps the limit", async () => {
    const invoice = await sentInvoice();
    await pay(invoice, 1000);
    await asService(db, () => db.query("update public.invoices set status = 'sent', token_expires_at = null where id = $1", [invoice]));
    expect(await daysLeft(invoice)).toBe(90);
  });

  it("another change of a paid invoice does not restart the 90 days", async () => {
    const invoice = await sentInvoice();
    await pay(invoice, 1000);
    await asService(db, () => db.query("update public.invoices set token_expires_at = now() + interval '5 days' where id = $1", [invoice]));
    await asService(db, () => db.query("update public.invoices set public_token_hash = 'x' where id = $1", [invoice]));
    expect(await daysLeft(invoice)).toBe(5);
  });
});
