import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;

let db: PGlite;
let owner: string;
let admin: string;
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

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;
const changed = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).affectedRows ?? 0;

type Row = Record<string, unknown>;
const insertInto = (table: string, row: Row) => {
  const keys = Object.keys(row);
  return one(`insert into public.${table} (${keys}) values (${keys.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(row));
};
const newBill = (extra: Row = {}, by = pm) =>
  asUser(db, by, () => insertInto("bills", { organization_id: org, job_id: job, contact_id: sub, bill_date: "2026-12-01", amount_cents: 1000, ...extra }));
const setStatus = (bill: string, status: string, by = accounting) =>
  asUser(db, by, () => changed("update public.bills set status = $2 where id = $1", [bill, status]));
const approved = async (extra: Row = {}) => {
  const bill = await newBill(extra);
  await setStatus(bill, "approved");
  return bill;
};
const pay = (bill: string, amount = 1000, paidOn = "2026-12-03", by = accounting) =>
  asUser(db, by, () => insertInto("bill_payments", { organization_id: org, bill_id: bill, amount_cents: amount, method: "check", paid_on: paidOn }));
const billRow = async (bill: string) =>
  (await rows("select status, paid_cents::int as paid, amount_cents::int as amount, approved_by from public.bills where id = $1", [bill]))[0];

const doc = (extra: Row) =>
  asService(db, () =>
    insertInto("contact_compliance_documents", {
      organization_id: org, contact_id: sub, storage_path: `${org}/${sub}/${crypto.randomUUID()}.pdf`, received_on: "2026-12-01", status: "accepted", ...extra,
    }),
  );
const w9 = () => doc({ kind: "w9", legal_name: "Ana Tile LLC", tax_classification: "llc_s", tin_type: "ein", tin_last4: "6789" });
const coi = (expires_on = "2027-06-30") => doc({ kind: "coi", coverage: "general_liability", expires_on });
const compliant = async () => {
  await w9();
  await coi();
};

const newPo = (status: "draft" | "sent" | "declined" | "void", contact = sub, inJob = job) =>
  asService(db, async () => {
    const po = await insertInto("purchase_orders", { organization_id: org, job_id: inJob, contact_id: contact });
    if (status === "void") await db.query("update public.purchase_orders set status = 'void' where id = $1", [po]);
    else if (status !== "draft") {
      await db.query("update public.purchase_orders set status = 'sent', snapshot = '{}', document_hash = $2, issued_on = '2026-12-01' where id = $1", [po, "a".repeat(64)]);
      if (status === "declined") await db.query("update public.purchase_orders set status = 'declined' where id = $1", [po]);
    }
    return po;
  });

beforeAll(async () => {
  db = await createTestDb();
  [owner, admin, pm, field, accounting, outsider] = await Promise.all(
    ["owner", "admin", "pm", "field", "accounting", "outsider"].map((n) => createUser(db, `${n}@example.com`)),
  );
  org = await asUser(db, owner, () => one("select public.create_organization('A') as id"));
  await asUser(db, outsider, () => one("select public.create_organization('B') as id"));
  await asService(db, async () => {
    for (const [user, role] of [[admin, "admin"], [pm, "pm"], [field, "field"], [accounting, "accounting"]]) {
      await db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, $3)", [user, org, role]);
    }
    const contact = (type: string) => insertInto("contacts", { organization_id: org, type, name: type });
    sub = await contact("sub");
    vendor = await contact("vendor");
    client = await contact("customer");
    const newJob = () => insertInto("jobs", { organization_id: org, customer_id: client, name: "Job" });
    job = await newJob();
    otherJob = await newJob();
  });
}, 60_000);

beforeEach(async () => {
  await db.query("delete from public.bill_payments");
  await db.query("delete from public.bills");
  await db.query("delete from public.contact_compliance_documents");
  await db.query("update public.contacts set type = 'sub' where id = $1", [sub]);
});

afterAll(async () => {
  await db?.close();
});

describe("payment block (spec R6)", () => {
  it("bill payment blocked without accepted w9", async () => {
    await coi();
    await doc({ kind: "w9", status: "pending_review", legal_name: "Ana", tax_classification: "llc_s", tin_type: "ein", tin_last4: "6789" });
    const bill = await approved();
    await expect(pay(bill)).rejects.toThrow(/sub_not_payable/);
    // the server's own client is blocked too
    await expect(asService(db, () => insertInto("bill_payments", { organization_id: org, bill_id: bill, amount_cents: 1, method: "check", paid_on: "2026-12-03" }))).rejects.toThrow(/sub_not_payable/);
    expect(await billRow(bill)).toMatchObject({ status: "approved", paid: 0 });
  });

  it("bill payment blocked once the COI has expired", async () => {
    await w9();
    // yesterday, whatever the day: a payment dated back then is refused today
    await coi("2020-01-01");
    const bill = await approved();
    await expect(pay(bill, 500, "2019-12-31")).rejects.toThrow(/sub_not_payable/);
    await coi("2999-12-31");
    await pay(bill, 500, "2019-12-31");
    await pay(bill, 500, "2026-12-03");
    expect(await billRow(bill)).toMatchObject({ status: "paid", paid: 1000 });
  });

  it("a vendor needs no papers", async () => {
    const bill = await approved({ contact_id: vendor });
    await pay(bill);
    expect(await billRow(bill)).toMatchObject({ status: "paid" });
  });

  it("only the office takes the sub type away from a contact", async () => {
    const retype = (by: string, type = "vendor") => asUser(db, by, () => changed("update public.contacts set type = $2 where id = $1", [sub, type]));
    await expect(retype(pm)).rejects.toThrow(DENIED);
    // the rest of the contact stays editable for the pm
    expect(await asUser(db, pm, () => changed("update public.contacts set name = 'Ana', type = 'sub' where id = $1", [sub]))).toBe(1);
    expect(await asUser(db, pm, () => changed("update public.contacts set type = 'sub' where id = $1", [vendor]))).toBe(1);
    await db.query("update public.contacts set type = 'vendor' where id = $1", [vendor]);
    for (const by of [owner, admin, accounting]) {
      expect(await retype(by)).toBe(1);
      expect(await retype(by, "sub")).toBe(1);
    }
  });
});

describe("approval and payment", () => {
  beforeEach(compliant);

  it("payment on submitted bill fails", async () => {
    const bill = await newBill();
    await expect(pay(bill)).rejects.toThrow(/bill_not_approved/);
    await setStatus(bill, "rejected");
    await expect(pay(bill)).rejects.toThrow(/bill_not_approved/);
  });

  it("overpayment fails", async () => {
    const bill = await approved();
    await expect(pay(bill, 1001)).rejects.toThrow(/bill_over_balance/);
    await pay(bill, 600);
    await expect(pay(bill, 401)).rejects.toThrow(/bill_over_balance/);
    expect(await billRow(bill)).toMatchObject({ status: "partially_paid", paid: 600 });
  });

  it("pm cannot approve", async () => {
    const bill = await newBill();
    expect(await setStatus(bill, "approved", pm)).toBe(0);
    expect(await billRow(bill)).toMatchObject({ status: "submitted", approved_by: null });
  });

  it("pm and field cannot pay, and another company learns nothing", async () => {
    const bill = await approved();
    for (const by of [pm, field, outsider]) await expect(pay(bill, 1, "2026-12-03", by)).rejects.toThrow(DENIED);
    await expect(pay(bill, 5000, "2026-12-03", outsider)).rejects.toThrow(DENIED);
  });

  it("accounting approves and pays", async () => {
    const bill = await newBill();
    expect(await setStatus(bill, "approved")).toBe(1);
    expect(await billRow(bill)).toMatchObject({ status: "approved", approved_by: accounting });
    await pay(bill);
    expect(await billRow(bill)).toMatchObject({ status: "paid", paid: 1000 });
  });

  it("owner or admin deletes a payment and the bill goes back; accounting does not", async () => {
    const bill = await approved();
    const first = await pay(bill, 400);
    const second = await pay(bill, 600);
    const remove = (id: string, by: string) => asUser(db, by, () => changed("delete from public.bill_payments where id = $1", [id]));
    expect(await remove(second, accounting)).toBe(0);
    expect(await remove(second, admin)).toBe(1);
    expect(await billRow(bill)).toMatchObject({ status: "partially_paid", paid: 400 });
    expect(await remove(first, owner)).toBe(1);
    expect(await billRow(bill)).toMatchObject({ status: "approved", paid: 0 });
  });

  it("nobody edits a payment", async () => {
    const payment = await pay(await approved(), 100);
    const edit = () => db.query("update public.bill_payments set amount_cents = 1 where id = $1", [payment]);
    for (const by of [owner, accounting]) await expect(asUser(db, by, edit)).rejects.toThrow(DENIED);
    await expect(asService(db, edit)).rejects.toThrow(/cannot be changed/);
  });

  it("amounts, balances and approval stamps are not writable through the API", async () => {
    const bill = await approved();
    for (const set of ["amount_cents = 1", "paid_cents = 1000", "approved_by = null", "contact_id = contact_id", "source = 'portal'"]) {
      await expect(asUser(db, owner, () => db.query(`update public.bills set ${set} where id = $1`, [bill])), set).rejects.toThrow(DENIED);
    }
    await expect(asService(db, () => db.query("update public.bills set amount_cents = 1 where id = $1", [bill]))).rejects.toThrow(/cannot be changed/);
    for (const extra of [{ status: "approved" }, { paid_cents: 1000 }, { source: "portal" }]) {
      await expect(newBill(extra, owner)).rejects.toThrow(DENIED);
    }
    await expect(asUser(db, owner, () => db.query("delete from public.bills where id = $1", [bill]))).rejects.toThrow(DENIED);
  });

  it("a status is never declared paid, and a bill with money on it is not voided", async () => {
    const bill = await approved();
    await expect(setStatus(bill, "paid")).rejects.toThrow(/check constraint/);
    await pay(bill, 100);
    await expect(setStatus(bill, "void")).rejects.toThrow(/cannot be changed|check constraint/);
    await expect(setStatus(bill, "approved")).rejects.toThrow(/check constraint/);
    await expect(setStatus(bill, "rejected")).rejects.toThrow(/cannot be changed/);
  });

  it("a rejected bill keeps its reason and cannot be approved later", async () => {
    const bill = await newBill();
    await asUser(db, accounting, () => db.query("update public.bills set status = 'rejected', rejection_reason = 'Wrong job' where id = $1", [bill]));
    await expect(setStatus(bill, "approved")).rejects.toThrow(/cannot be changed/);
    expect(await setStatus(bill, "void")).toBe(1);
  });

  it("amount must be positive", async () => {
    for (const amount_cents of [0, -1]) await expect(newBill({ amount_cents })).rejects.toThrow(/check constraint/);
    await expect(pay(await approved(), 0)).rejects.toThrow(/check constraint/);
  });
});

describe("bill links", () => {
  it("goes to a sub or a vendor only", async () => {
    await expect(newBill({ contact_id: client })).rejects.toThrow(/sub or a vendor/);
  });

  it("takes a sent order of the same job and contact", async () => {
    await newBill({ purchase_order_id: await newPo("sent") });
    await expect(newBill({ purchase_order_id: await newPo("sent", vendor) })).rejects.toThrow(/foreign key/);
    await expect(newBill({ purchase_order_id: await newPo("sent", sub, otherJob) })).rejects.toThrow(/foreign key/);
    for (const status of ["draft", "declined", "void"] as const) {
      await expect(newBill({ purchase_order_id: await newPo(status) }, accounting), status).rejects.toThrow(/cannot be billed/);
    }
  });

  it("an order with live bills is not voided", async () => {
    const po = await newPo("sent");
    const bill = await newBill({ purchase_order_id: po });
    const voidPo = () => asUser(db, pm, () => changed("update public.purchase_orders set status = 'void' where id = $1", [po]));
    await expect(voidPo()).rejects.toThrow(/purchase_order_has_bills/);
    await setStatus(bill, "rejected");
    expect(await voidPo()).toBe(1);
  });
});
