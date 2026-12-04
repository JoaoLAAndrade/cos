// Findings of the Phase 2 audit (docs/reviews/2026-12-04-auditoria-fase-2.md).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asAnon, asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;
const HASH = "a".repeat(64);
const MB = 1024 * 1024;

let db: PGlite;
let owner: string, admin: string, pm: string, field: string, accounting: string, outsider: string;
let org: string, job: string, sub: string, client: string;
let today: string;

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;
const changed = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).affectedRows ?? 0;
type Row = Record<string, unknown>;
const insertInto = (table: string, row: Row) => {
  const keys = Object.keys(row);
  return one(`insert into public.${table} (${keys}) values (${keys.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(row));
};
/** `days` from today in New York. */
const day = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const doc = (extra: Row) =>
  asService(db, () =>
    insertInto("contact_compliance_documents", {
      organization_id: org, contact_id: sub, storage_path: `${org}/${sub}/${crypto.randomUUID()}.pdf`, received_on: day(0), status: "accepted", ...extra,
    }),
  );
const w9 = () => doc({ kind: "w9", legal_name: "Ana Tile LLC", tax_classification: "llc_s", tin_type: "ein", tin_last4: "6789" });
const coi = (expires_on = day(200)) => doc({ kind: "coi", coverage: "general_liability", expires_on });

const approvedBill = async (amount = 1000) => {
  const bill = await asUser(db, accounting, () =>
    insertInto("bills", { organization_id: org, job_id: job, contact_id: sub, bill_date: day(-30), amount_cents: amount }),
  );
  await asUser(db, accounting, () => db.query("update public.bills set status = 'approved' where id = $1", [bill]));
  return bill;
};
const pay = (bill: string, amount = 1000, paidOn = day(0), by = accounting) =>
  asUser(db, by, () => insertInto("bill_payments", { organization_id: org, bill_id: bill, amount_cents: amount, method: "check", paid_on: paidOn }));
const request = (billPayment: string, amount = 1000, extra: Row = {}) =>
  asUser(db, accounting, () =>
    insertInto("lien_waivers", { organization_id: org, job_id: job, direction: "incoming", form: "final", status: "requested", amount_cents: amount, contact_id: sub, bill_payment_id: billPayment, ...extra }),
  );
const remove = (billPayment: string, by = owner) => asUser(db, by, () => db.query("select public.delete_bill_payment($1)", [billPayment]));
const waiver = async (id: string) =>
  (await rows("select status, bill_payment_id, amount_cents::int as amount from public.lien_waivers where id = $1", [id]))[0];
const billRow = async (id: string) => (await rows("select status, paid_cents::int as paid from public.bills where id = $1", [id]))[0];

beforeAll(async () => {
  db = await createTestDb();
  [owner, admin, pm, field, accounting, outsider] = await Promise.all(
    ["owner", "admin", "pm", "field", "accounting", "outsider"].map((n) => createUser(db, `${n}@example.com`)),
  );
  org = await asUser(db, owner, () => one("select public.create_organization('A') as id"));
  await asUser(db, outsider, () => one("select public.create_organization('B') as id"));
  today = (await rows<{ d: string }>("select to_char(now() at time zone 'America/New_York', 'YYYY-MM-DD') as d"))[0].d;
  await asService(db, async () => {
    for (const [user, role] of [[admin, "admin"], [pm, "pm"], [field, "field"], [accounting, "accounting"]]) {
      await db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, $3)", [user, org, role]);
    }
    sub = await insertInto("contacts", { organization_id: org, type: "sub", name: "Sub" });
    client = await insertInto("contacts", { organization_id: org, type: "customer", name: "Client" });
    job = await insertInto("jobs", { organization_id: org, customer_id: client, name: "Job" });
  });
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    alter table public.lien_waivers disable trigger user; delete from public.lien_waivers; alter table public.lien_waivers enable trigger user;
    alter table public.signatures disable trigger user; delete from public.signatures; alter table public.signatures enable trigger user;
    delete from public.bill_payments; delete from public.bills; delete from public.contact_compliance_documents;
    delete from public.time_entries;
  `);
});

afterAll(async () => {
  await db?.close();
});

describe("ALTO-1: a back date does not lift the COI block", () => {
  it("refuses a back-dated payment once the COI has expired, from the server too", async () => {
    await w9();
    await coi(day(-3));
    const bill = await approvedBill();
    await expect(pay(bill, 500, day(-10))).rejects.toThrow(/sub_not_payable/);
    await expect(pay(bill, 500, day(-10), owner)).rejects.toThrow(/sub_not_payable/);
    await expect(asService(db, () => insertInto("bill_payments", { organization_id: org, bill_id: bill, amount_cents: 1, method: "check", paid_on: day(-10) }))).rejects.toThrow(/sub_not_payable/);
    expect(await billRow(bill)).toEqual({ status: "approved", paid: 0 });
  });

  it("refuses a payment dated in the future", async () => {
    await w9();
    await coi();
    const bill = await approvedBill();
    await expect(pay(bill, 500, day(1))).rejects.toThrow(/payment_in_future/);
  });

  it("takes a past date while the COI covers both days", async () => {
    await w9();
    await coi(day(0));
    const bill = await approvedBill();
    await pay(bill, 1000, day(-10));
    expect(await billRow(bill)).toEqual({ status: "paid", paid: 1000 });
  });
});

describe("MEDIO-1: a wrong payment can be deleted", () => {
  const setup = async () => {
    await w9();
    await coi();
    const bill = await approvedBill();
    return { bill, payment: await pay(bill) };
  };

  it("voids and unlinks a requested waiver in the same step", async () => {
    for (const by of [owner, admin]) {
      await db.exec("delete from public.contact_compliance_documents");
      const { bill, payment } = await setup();
      const id = await request(payment);
      await remove(payment, by);
      expect(await waiver(id)).toEqual({ status: "void", bill_payment_id: null, amount: 1000 });
      expect(await billRow(bill)).toEqual({ status: "approved", paid: 0 });
    }
  });

  it("unlinks an already void waiver", async () => {
    const { payment } = await setup();
    const id = await request(payment);
    await asUser(db, accounting, () => db.query("update public.lien_waivers set status = 'void' where id = $1", [id]));
    await remove(payment);
    expect(await waiver(id)).toMatchObject({ status: "void", bill_payment_id: null });
  });

  it("a signed waiver still holds the payment", async () => {
    const { bill, payment } = await setup();
    const id = await request(payment);
    await asService(db, () => db.query("select public.sign_incoming_waiver($1, $2, 'Ana Tile', $3, $4, '1.2.3.4', 't')", [id, sub, `${org}/${id}.png`, HASH]));
    await expect(remove(payment)).rejects.toThrow(/waiver_signed/);
    expect(await waiver(id)).toMatchObject({ status: "signed", bill_payment_id: payment });
    expect(await billRow(bill)).toEqual({ status: "paid", paid: 1000 });
  });

  it("is owner and admin only", async () => {
    const { bill, payment } = await setup();
    const id = await request(payment);
    for (const by of [accounting, pm, field, outsider]) await expect(remove(payment, by)).rejects.toThrow(DENIED);
    await expect(asAnon(db, () => db.query("select public.delete_bill_payment($1)", [payment]))).rejects.toThrow(DENIED);
    expect(await waiver(id)).toMatchObject({ status: "requested", bill_payment_id: payment });
    expect(await billRow(bill)).toEqual({ status: "paid", paid: 1000 });
  });

  it("nobody unlinks a waiver by hand", async () => {
    const { payment } = await setup();
    const id = await request(payment);
    await expect(asUser(db, owner, () => db.query("update public.lien_waivers set bill_payment_id = null where id = $1", [id]))).rejects.toThrow(DENIED);
    await expect(asService(db, () => db.query("update public.lien_waivers set bill_payment_id = null where id = $1", [id]))).rejects.toThrow(/cannot be changed/);
  });
});

describe("MEDIO-2: a waiver says what was paid", () => {
  const clientPayment = () =>
    asService(db, async () => {
      const invoice = await insertInto("invoices", { organization_id: org, job_id: job, kind: "deposit", subtotal_cents: 1000, tax_cents: 0, total_cents: 1000 });
      await db.query("update public.invoices set status = 'sent' where id = $1", [invoice]);
      return insertInto("payments", { organization_id: org, invoice_id: invoice, amount_cents: 500, method: "check" });
    });
  const outgoing = (payment: string, amount: number) =>
    asUser(db, accounting, () =>
      insertInto("lien_waivers", { organization_id: org, job_id: job, direction: "outgoing", form: "interim", amount_cents: amount, through_date: day(0), payment_id: payment }),
    );

  it("nobody edits the amount", async () => {
    await w9();
    await coi();
    const id = await request(await pay(await approvedBill()));
    for (const by of [owner, accounting]) {
      await expect(asUser(db, by, () => changed("update public.lien_waivers set amount_cents = 1 where id = $1", [id]))).rejects.toThrow(DENIED);
    }
    await expect(asService(db, () => db.query("update public.lien_waivers set amount_cents = 1 where id = $1", [id]))).rejects.toThrow(/waiver_amount/);
  });

  it("incoming equals the payment", async () => {
    await w9();
    await coi();
    const payment = await pay(await approvedBill());
    for (const amount of [999, 1001]) await expect(request(payment, amount)).rejects.toThrow(/waiver_amount/);
    await request(payment, 1000);
  });

  it("outgoing is at most the payment", async () => {
    const payment = await clientPayment();
    await expect(outgoing(payment, 501)).rejects.toThrow(/waiver_amount/);
    await outgoing(payment, 400);
  });
});

describe("BAIXO-1: nobody but owner and admin corrects their own hours", () => {
  const entry = (user: string) =>
    asService(db, () =>
      insertInto("time_entries", { organization_id: org, user_id: user, job_id: job, clock_in_at: "2026-01-05T13:00:00Z", clock_out_at: "2026-01-05T21:00:00Z", in_location_status: "ok" }),
    );
  const edit = (by: string, id: string) =>
    asUser(db, by, () => db.query("select public.edit_time_entry($1, '2026-01-05T12:00:00Z', '2026-01-05T21:00:00Z', 'forgot')", [id]));

  it("refuses the pm on the pm's own entry only", async () => {
    await expect(edit(pm, await entry(pm))).rejects.toThrow(/own_time_entry/);
    await edit(pm, await entry(field));
    for (const by of [owner, admin]) await edit(by, await entry(by));
  });
});

describe("BAIXO-2: 25 MB per link per day", () => {
  const link = async () => {
    const hash = crypto.randomUUID().replaceAll("-", "").repeat(2);
    await asUser(db, owner, () => db.query("select public.issue_portal_link($1, $2)", [sub, hash]));
    return one("select id from public.vendor_portal_links where token_hash = $1", [hash]);
  };
  const allowed = (id: string, bytes: number) =>
    asService(db, async () => (await rows<{ r: boolean }>("select public.portal_upload_allowed($1, $2) as r", [id, bytes]))[0].r);

  it("adds up the bytes and starts again the next day", async () => {
    const id = await link();
    for (let i = 0; i < 6; i++) expect(await allowed(id, 4 * MB)).toBe(true);
    expect(await allowed(id, 1 * MB + 1)).toBe(false);
    expect(await allowed(id, 1 * MB)).toBe(true);
    expect(await allowed(id, 1)).toBe(false);
    await db.query("update public.vendor_portal_links set upload_day = (now() at time zone 'America/New_York')::date - 1 where id = $1", [id]);
    expect(await allowed(id, 4 * MB)).toBe(true);
  });

  it("refuses a size that is not one, and a single file above the day", async () => {
    const id = await link();
    for (const bytes of [0, -1, 26 * MB]) expect(await allowed(id, bytes)).toBe(false);
  });
});

describe("BAIXO-4: the scan is a fresh upload of the caller", () => {
  const file = (by: string | null, extra: Row = {}) =>
    asService(db, () =>
      insertInto("files", { organization_id: org, job_id: job, storage_path: `${org}/${job}/${crypto.randomUUID()}.pdf`, mime_type: "application/pdf", size_bytes: 10, uploaded_by: by, ...extra }),
    );
  const attach = (id: string, fileId: string) =>
    asUser(db, accounting, () => changed("update public.lien_waivers set status = 'signed', upload_file_id = $2 where id = $1", [id, fileId]));
  const requested = async () => {
    await w9();
    await coi();
    return request(await pay(await approvedBill()));
  };

  it("refuses someone else's, an old one, a bill's and a receipt", async () => {
    const id = await requested();
    const ofBill = await file(accounting);
    await asService(db, () => insertInto("bills", { organization_id: org, job_id: job, contact_id: sub, bill_date: day(0), amount_cents: 5, file_id: ofBill }));
    const receipt = await file(accounting);
    await asService(db, () => insertInto("job_expenses", { organization_id: org, job_id: job, cost_type: "material", description: "x", amount_cents: 5, spent_on: day(0), receipt_file_id: receipt }));
    const old = await file(accounting, { created_at: new Date(Date.now() - 31 * 60_000).toISOString() });
    for (const bad of [await file(owner), await file(null), old, ofBill, receipt]) {
      await expect(attach(id, bad)).rejects.toThrow(/waiver_scan/);
    }
    expect(await waiver(id)).toMatchObject({ status: "requested" });
    expect(await attach(id, await file(accounting))).toBe(1);
  });
});
