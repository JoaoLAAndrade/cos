import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asAnon, asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;
const FROZEN = /cannot be changed/i;
const HASH = "a".repeat(64);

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
let otherSub: string;
let payment: string;
let billPayment: string;
let upload: string;

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;
const changed = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).affectedRows ?? 0;

type Row = Record<string, unknown>;
const insertInto = (table: string, row: Row) => {
  const keys = Object.keys(row);
  return one(`insert into public.${table} (${keys}) values (${keys.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(row));
};

const outgoing = (extra: Row = {}, by = accounting) =>
  asUser(db, by, () =>
    insertInto("lien_waivers", { organization_id: org, job_id: job, direction: "outgoing", form: "interim", amount_cents: 500, through_date: "2026-12-03", payment_id: payment, ...extra }),
  );
const incoming = (extra: Row = {}, by = accounting) =>
  asUser(db, by, () =>
    insertInto("lien_waivers", { organization_id: org, job_id: job, direction: "incoming", form: "final", status: "requested", amount_cents: 1000, contact_id: sub, bill_payment_id: billPayment, ...extra }),
  );

const signaturePath = (id: string) => `${org}/${id}.png`;
const signOutgoing = (id: string, by = owner) =>
  asUser(db, by, () => db.query("select public.sign_outgoing_waiver($1, 'Joao Owner', $2, $3)", [id, signaturePath(id), HASH]));
const signIncoming = (id: string, contact = sub) =>
  asService(db, async () =>
    (await rows<{ result: { status: string } }>("select public.sign_incoming_waiver($1, $2, 'Ana Tile', $3, $4, '1.2.3.4', 'test') as result", [id, contact, signaturePath(id), HASH]))[0].result.status,
  );
const waiver = async (id: string) =>
  (await rows("select status, signer_name, signed_at, signed_pdf_path, document_hash, upload_file_id, form_text_version from public.lien_waivers where id = $1", [id]))[0];
const signatures = async (id: string) => rows("select document_type, action, signer_name, consent, ip from public.signatures where document_id = $1", [id]);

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
    const contact = (type: string, name = type) => insertInto("contacts", { organization_id: org, type, name });
    sub = await contact("sub");
    otherSub = await contact("sub", "other sub");
    const client = await contact("customer");
    const vendor = await contact("vendor");
    const newJob = () => insertInto("jobs", { organization_id: org, customer_id: client, name: "Job" });
    job = await newJob();
    otherJob = await newJob();
    const invoice = await insertInto("invoices", { organization_id: org, job_id: job, kind: "deposit", subtotal_cents: 1000, tax_cents: 0, total_cents: 1000 });
    await db.query("update public.invoices set status = 'sent' where id = $1", [invoice]);
    payment = await insertInto("payments", { organization_id: org, invoice_id: invoice, amount_cents: 500, method: "check" });
    const bill = await insertInto("bills", { organization_id: org, job_id: job, contact_id: vendor, bill_date: "2026-12-01", amount_cents: 1000 });
    await db.query("update public.bills set status = 'approved' where id = $1", [bill]);
    // the payment is a vendor's; the waivers below that point at it use that contact
    sub = vendor;
    billPayment = await insertInto("bill_payments", { organization_id: org, bill_id: bill, amount_cents: 1000, method: "check", paid_on: "2026-12-03" });
    upload = await insertInto("files", { organization_id: org, job_id: job, storage_path: `${org}/${job}/paper.pdf`, mime_type: "application/pdf", size_bytes: 10, uploaded_by: accounting });
  });
}, 60_000);

// signed waivers cannot be deleted, by design
beforeEach(async () => {
  await db.exec("alter table public.lien_waivers disable trigger user; delete from public.lien_waivers; alter table public.lien_waivers enable trigger user;");
  await db.exec("alter table public.signatures disable trigger user; delete from public.signatures; alter table public.signatures enable trigger user;");
});

afterAll(async () => {
  await db?.close();
});

describe("job fields for the waiver form", () => {
  const update = (by: string) =>
    asUser(db, by, () =>
      changed("update public.jobs set property_city = 'Marietta', property_county = 'Cobb', property_owner_name = 'Jane', hired_by_name = 'Builder', property_legal_description = 'Lot 1' where id = $1", [job]),
    );

  it("are written by who writes jobs", async () => {
    expect(await update(owner)).toBe(1);
    for (const user of [pm, field, accounting, outsider]) expect(await update(user)).toBe(0);
  });
});

describe("outgoing waivers", () => {
  it("accounting prepares and edits a draft; pm and field do neither", async () => {
    const id = await outgoing();
    expect(await waiver(id)).toMatchObject({ status: "draft", form_text_version: "ga-44-14-366-2021" });
    expect(await asUser(db, accounting, () => changed("update public.lien_waivers set contractor_name = 'Builder' where id = $1", [id]))).toBe(1);
    for (const user of [pm, field, outsider]) {
      await expect(outgoing({}, user)).rejects.toThrow(DENIED);
      expect(await asUser(db, user, () => rows("select id from public.lien_waivers"))).toEqual([]);
      expect(await asUser(db, user, () => changed("update public.lien_waivers set contractor_name = 'X' where id = $1", [id]))).toBe(0);
    }
    await expect(asAnon(db, () => rows("select id from public.lien_waivers"))).rejects.toThrow(DENIED);
  });

  it("interim requires a through date, final takes none", async () => {
    await expect(outgoing({ through_date: null })).rejects.toThrow(/check constraint/i);
    await expect(outgoing({ form: "final" })).rejects.toThrow(/check constraint/i);
    await outgoing({ form: "final", through_date: null });
  });

  it("a payment of another job is refused", async () => {
    await expect(outgoing({ job_id: otherJob })).rejects.toThrow(/another job/i);
  });

  it("accounting cannot sign outgoing", async () => {
    const id = await outgoing();
    for (const user of [accounting, pm, field, outsider]) await expect(signOutgoing(id, user)).rejects.toThrow(DENIED);
    await expect(asUser(db, owner, () => changed("update public.lien_waivers set status = 'signed' where id = $1", [id]))).rejects.toThrow(DENIED);
    await expect(asUser(db, accounting, () => changed("update public.lien_waivers set signer_name = 'X' where id = $1", [id]))).rejects.toThrow(DENIED);
    await expect(outgoing({ status: "signed" })).rejects.toThrow(DENIED);
    expect(await waiver(id)).toMatchObject({ status: "draft", signer_name: null });
  });

  it("owner and admin sign a draft once", async () => {
    for (const signer of [owner, admin]) {
      const id = await outgoing();
      await signOutgoing(id, signer);
      expect(await waiver(id)).toMatchObject({ status: "signed", signer_name: "Joao Owner", document_hash: HASH, signed_pdf_path: `${org}/${job}/waiver-${id}.pdf` });
      expect(await signatures(id)).toMatchObject([{ document_type: "lien_waiver", action: "accepted", consent: true }]);
      await expect(signOutgoing(id, signer)).rejects.toThrow(/only a draft/i);
    }
  });

  it("signing refuses a bad hash and a signature stored by another company", async () => {
    const id = await outgoing();
    const call = (path: string, hash: string) => asUser(db, owner, () => db.query("select public.sign_outgoing_waiver($1, 'Joao', $2, $3)", [id, path, hash]));
    await expect(call(signaturePath(id), "nope")).rejects.toThrow(/invalid/i);
    await expect(call(`${outsider}/${id}.png`, HASH)).rejects.toThrow(/invalid/i);
    expect(await waiver(id)).toMatchObject({ status: "draft" });
  });

  it("signed waiver cannot be updated", async () => {
    const id = await outgoing();
    await signOutgoing(id);
    expect(await asUser(db, owner, () => changed("update public.lien_waivers set contractor_name = 'X' where id = $1", [id]))).toBe(0);
    expect(await asUser(db, owner, () => changed("update public.lien_waivers set status = 'void' where id = $1", [id]))).toBe(0);
    expect(await asUser(db, owner, () => changed("delete from public.lien_waivers where id = $1", [id]))).toBe(0);
    // not even the server
    for (const sql of ["update public.lien_waivers set amount_cents = 1 where id = $1", "update public.lien_waivers set status = 'void' where id = $1", "delete from public.lien_waivers where id = $1"]) {
      await expect(asService(db, () => db.query(sql, [id]))).rejects.toThrow(FROZEN);
    }
  });

  it("a draft is voided or deleted, and a void one stays void", async () => {
    const id = await outgoing();
    expect(await asUser(db, accounting, () => changed("update public.lien_waivers set status = 'void' where id = $1", [id]))).toBe(1);
    await expect(signOutgoing(id)).rejects.toThrow(/only a draft/i);
    expect(await asUser(db, accounting, () => changed("update public.lien_waivers set status = 'draft' where id = $1", [id]))).toBe(0);
    const draft = await outgoing();
    expect(await asUser(db, accounting, () => changed("delete from public.lien_waivers where id = $1", [draft]))).toBe(1);
  });
});

describe("incoming waivers", () => {
  it("finance requests, pm only reads, field sees nothing", async () => {
    const id = await incoming();
    expect(await asUser(db, pm, () => rows("select id from public.lien_waivers"))).toHaveLength(1);
    expect(await asUser(db, field, () => rows("select id from public.lien_waivers"))).toEqual([]);
    await expect(incoming({}, pm)).rejects.toThrow(DENIED);
    expect(await asUser(db, pm, () => changed("update public.lien_waivers set status = 'void' where id = $1", [id]))).toBe(0);
  });

  it("the bill payment must be of the same job and contact", async () => {
    await expect(incoming({ contact_id: otherSub })).rejects.toThrow(/another job or contact/i);
    await expect(incoming({ job_id: otherJob })).rejects.toThrow(/another job or contact/i);
  });

  it("sign_incoming_waiver with other contact is invalid", async () => {
    const id = await incoming();
    expect(await signIncoming(id, otherSub)).toBe("invalid");
    expect(await waiver(id)).toMatchObject({ status: "requested", signer_name: null });
    expect(await signatures(id)).toEqual([]);
  });

  it("the server signs a request once; a draft or outgoing one is invalid", async () => {
    const id = await incoming();
    expect(await signIncoming(id)).toBe("signed");
    expect(await signIncoming(id)).toBe("already_signed");
    expect(await signatures(id)).toMatchObject([{ document_type: "lien_waiver", ip: "1.2.3.4", signer_name: "Ana Tile" }]);
    expect(await waiver(id)).toMatchObject({ status: "signed", signed_pdf_path: `${org}/${job}/waiver-${id}.pdf` });
    expect(await signIncoming(await incoming({ status: "draft" }))).toBe("invalid");
    expect(await signIncoming(await outgoing())).toBe("invalid");
  });

  it("users cannot call the server signing function", async () => {
    const id = await incoming();
    await expect(
      asUser(db, owner, () => db.query("select public.sign_incoming_waiver($1, $2, 'Ana', $3, $4, null, null)", [id, sub, signaturePath(id), HASH])),
    ).rejects.toThrow(DENIED);
    await expect(signOutgoing(id)).rejects.toThrow(/only a draft/i);
  });

  it("a scanned paper waiver marks it signed; without the file it does not", async () => {
    const id = await incoming();
    await expect(asUser(db, accounting, () => changed("update public.lien_waivers set status = 'signed' where id = $1", [id]))).rejects.toThrow(DENIED);
    expect(await asUser(db, accounting, () => changed("update public.lien_waivers set status = 'signed', upload_file_id = $2 where id = $1", [id, upload]))).toBe(1);
    const row = await waiver(id);
    expect(row).toMatchObject({ status: "signed", upload_file_id: upload, signer_name: null });
    expect(row.signed_at).not.toBeNull();
    expect(await signIncoming(id)).toBe("already_signed");
  });
});
