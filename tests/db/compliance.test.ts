import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asAnon, asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;

let db: PGlite;
let owner: string;
let admin: string;
let pm: string;
let field: string;
let accounting: string;
let outsider: string; // owner of another org
let org: string;
let sub: string;
let vendor: string;
let foreignSub: string;

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;
const path = (contact = sub, inOrg = org, name = `${crypto.randomUUID()}.pdf`) => `${inOrg}/${contact}/${name}`;

type Doc = Record<string, unknown>;
const W9: Doc = { kind: "w9", legal_name: "Ana Tile LLC", tax_classification: "llc_s", tin_type: "ein", tin_last4: "6789" };
const COI: Doc = { kind: "coi", coverage: "general_liability", expires_on: "2027-06-30" };

/** Inserts a document as the current role. */
const insert = (doc: Doc, contact = sub) => {
  const all: Doc = { organization_id: org, contact_id: contact, storage_path: path(contact), received_on: "2026-12-03", ...doc };
  const keys = Object.keys(all);
  return one(`insert into public.contact_compliance_documents (${keys}) values (${keys.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(all));
};
const add = (doc: Doc, contact = sub, by = accounting) => asUser(db, by, () => insert(doc, contact));
const payable = (date: string | null, contact = sub, by = accounting) =>
  asUser(db, by, async () => (await rows<{ ok: boolean }>("select public.sub_payable_on($1, $2) as ok", [contact, date]))[0].ok);
const seen = (by: string) => asUser(db, by, () => rows<{ kind: string }>("select id, kind from public.contact_compliance_documents order by kind"));

beforeAll(async () => {
  db = await createTestDb();
  [owner, admin, pm, field, accounting, outsider] = await Promise.all(
    ["owner", "admin", "pm", "field", "accounting", "outsider"].map((n) => createUser(db, `${n}@example.com`)),
  );
  org = await asUser(db, owner, () => one("select public.create_organization('A') as id"));
  const other = await asUser(db, outsider, () => one("select public.create_organization('B') as id"));
  await asService(db, async () => {
    for (const [user, role] of [[admin, "admin"], [pm, "pm"], [field, "field"], [accounting, "accounting"]]) {
      await db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, $3)", [user, org, role]);
    }
    const contact = (inOrg: string, type: string) => one("insert into public.contacts (organization_id, type, name) values ($1, $2, 'N') returning id", [inOrg, type]);
    sub = await contact(org, "sub");
    vendor = await contact(org, "vendor");
    foreignSub = await contact(other, "sub");
  });
}, 60_000);

beforeEach(async () => {
  await db.query("delete from public.contact_compliance_documents");
  await db.query("delete from storage.objects");
});

afterAll(async () => {
  await db?.close();
});

describe("compliance documents", () => {
  it("table has no full tin column", async () => {
    const columns = await rows<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema = 'public' and column_name ~* '(tin|ssn|ein)(_|$)' and table_name = 'contact_compliance_documents'",
    );
    expect(columns.map((c) => c.column_name)).toEqual(["tin_type", "tin_last4"]); // the kind of number and its end, never the number
  });

  it("tin_last4 takes four digits only", async () => {
    for (const tin_last4 of ["67890", "678", "67a9", "123456789"]) {
      await expect(add({ ...W9, tin_last4 })).rejects.toThrow(/check constraint/);
    }
  });

  it("a full TIN typed into a text field or a file name is refused", async () => {
    for (const doc of [
      { ...W9, legal_name: "Ana 123-45-6789" },
      { ...W9, business_name: "12-3456789" },
      { ...W9, legal_name: "123456789" },
      { ...W9, storage_path: path(sub, org, "w9-123-45-6789.pdf") },
    ]) {
      await expect(add(doc)).rejects.toThrow(/check constraint|row-level security/);
    }
    const id = await add(W9);
    await expect(asUser(db, accounting, () => db.query("update public.contact_compliance_documents set status = 'rejected', rejection_reason = 'SSN 123 45 6789' where id = $1", [id]))).rejects.toThrow(/check constraint/);
  });

  it("w9 and coi require their own fields and no others", async () => {
    for (const missing of ["legal_name", "tax_classification", "tin_type", "tin_last4"]) {
      await expect(add({ ...W9, [missing]: null }), missing).rejects.toThrow(/check constraint/);
    }
    for (const missing of ["coverage", "expires_on"]) {
      await expect(add({ ...COI, [missing]: null }), missing).rejects.toThrow(/check constraint/);
    }
    await expect(add({ ...COI, tin_last4: "6789" })).rejects.toThrow(/check constraint/);
    await expect(add({ ...W9, expires_on: "2027-01-01" })).rejects.toThrow(/check constraint/);
  });

  it("the file sits in the folder of its own company and contact", async () => {
    await expect(add({ ...W9, storage_path: path(vendor) })).rejects.toThrow(/check constraint/);
    await expect(asUser(db, accounting, () => insert(W9, foreignSub))).rejects.toThrow(/foreign key/);
  });

  it("only owner, admin and accounting write", async () => {
    for (const by of [owner, admin, accounting]) await add(W9, sub, by);
    for (const by of [pm, field, outsider]) {
      await expect(add(W9, sub, by)).rejects.toThrow(DENIED);
      await expect(add(COI, sub, by)).rejects.toThrow(DENIED);
    }
    await expect(asAnon(db, () => rows("select id from public.contact_compliance_documents"))).rejects.toThrow(DENIED);
  });

  it("pm cannot read w9 rows", async () => {
    await add(W9);
    await add(COI);
    expect((await seen(accounting)).map((r) => r.kind)).toEqual(["w9", "coi"]);
    expect((await seen(pm)).map((r) => r.kind)).toEqual(["coi"]);
    expect(await seen(field)).toEqual([]);
    expect(await seen(outsider)).toEqual([]);
  });

  it("no user selects the file path; whoever manages the document asks for it", async () => {
    const stored = path();
    const id = await add({ ...COI, storage_path: stored });
    for (const by of [owner, accounting, pm]) {
      await expect(asUser(db, by, () => rows("select storage_path from public.contact_compliance_documents"))).rejects.toThrow(DENIED);
    }
    const ask = (by: string) => asUser(db, by, async () => (await rows<{ p: string }>("select public.compliance_file_path($1) as p", [id]))[0].p);
    expect(await ask(accounting)).toBe(stored);
    for (const by of [pm, field, outsider]) await expect(ask(by)).rejects.toThrow(DENIED);
  });

  it("review stamps who and when; the data cannot be rewritten or deleted", async () => {
    const id = await add(COI);
    const review = (by: string, set: string) => asUser(db, by, async () => (await db.query(`update public.contact_compliance_documents set ${set} where id = $1`, [id])).affectedRows);
    expect(await review(pm, "status = 'accepted'")).toBe(0);
    expect(await review(accounting, "status = 'accepted'")).toBe(1);
    expect(await rows("select status, reviewed_by from public.contact_compliance_documents where id = $1 and reviewed_at is not null", [id])).toEqual([{ status: "accepted", reviewed_by: accounting }]);
    await expect(review(owner, "expires_on = '2099-01-01'")).rejects.toThrow(DENIED);
    await expect(review(owner, "reviewed_by = null")).rejects.toThrow(DENIED);
    await expect(asUser(db, owner, () => db.query("delete from public.contact_compliance_documents"))).rejects.toThrow(DENIED);
  });

  it("a portal document always arrives pending review", async () => {
    const id = await asService(db, () => insert({ ...COI, source: "portal", status: "accepted" }));
    expect(await rows("select status, reviewed_at from public.contact_compliance_documents where id = $1", [id])).toEqual([{ status: "pending_review", reviewed_at: null }]);
    await expect(add({ ...COI, source: "portal" })).rejects.toThrow(DENIED);
  });
});

describe("sub_payable_on", () => {
  const ok = { status: "accepted" };

  it("sub_payable_on false without accepted w9", async () => {
    await add({ ...COI, ...ok });
    expect(await payable("2026-12-03")).toBe(false);
    await add(W9); // pending review
    await add({ ...W9, status: "rejected" });
    expect(await payable("2026-12-03")).toBe(false);
    await add({ ...W9, ...ok });
    expect(await payable("2026-12-03")).toBe(true);
  });

  it("false when coi expired before date", async () => {
    await add({ ...W9, ...ok });
    await add({ ...COI, ...ok, expires_on: "2026-12-10" });
    expect(await payable("2026-12-10")).toBe(true);
    expect(await payable("2026-12-11")).toBe(false);
    expect(await payable(null)).toBe(false);
  });

  it("only an accepted general liability coi counts", async () => {
    await add({ ...W9, ...ok });
    await add({ ...COI, ...ok, coverage: "workers_comp" });
    await add(COI);
    expect(await payable("2026-12-03")).toBe(false);
  });

  it("who is not a sub is never blocked, and an unknown contact is not payable", async () => {
    expect(await payable("2026-12-03", vendor)).toBe(true);
    expect(await asService(db, async () => (await rows("select public.sub_payable_on($1, '2026-12-03') as ok", [crypto.randomUUID()]))[0])).toEqual({ ok: false });
  });

  it("the server calls it, outsiders and field do not", async () => {
    expect(await asService(db, async () => (await rows("select public.sub_payable_on($1, '2026-12-03') as ok", [sub]))[0])).toEqual({ ok: false });
    for (const by of [field, outsider]) await expect(payable("2026-12-03", sub, by)).rejects.toThrow(DENIED);
    await expect(asAnon(db, () => rows("select public.sub_payable_on($1, '2026-12-03')", [sub]))).rejects.toThrow(DENIED);
  });
});

describe("compliance bucket", () => {
  const upload = (by: string, name: string) => asUser(db, by, () => db.query("insert into storage.objects (bucket_id, name) values ('compliance', $1)", [name]));
  const objects = (by: string) => asUser(db, by, async () => (await rows("select name from storage.objects where bucket_id = 'compliance'")).length);
  const drop = (by: string) => asUser(db, by, async () => (await db.query("delete from storage.objects where bucket_id = 'compliance'")).affectedRows);

  it("is private, with size and type limits", async () => {
    expect(await rows("select public, file_size_limit::int as size, allowed_mime_types as types from storage.buckets where id = 'compliance'")).toEqual([
      { public: false, size: 5242880, types: ["application/pdf", "image/jpeg", "image/png"] },
    ]);
  });

  it("only owner, admin and accounting upload and read", async () => {
    await upload(accounting, path());
    for (const by of [owner, admin, accounting]) expect(await objects(by)).toBe(1);
    for (const by of [pm, field, outsider]) {
      expect(await objects(by)).toBe(0);
      await expect(upload(by, path())).rejects.toThrow(DENIED);
    }
  });

  it("refuses a free file name and a contact of another company", async () => {
    await expect(upload(accounting, path(sub, org, "ssn 123-45-6789.pdf"))).rejects.toThrow(DENIED);
    await expect(upload(accounting, path(foreignSub))).rejects.toThrow(DENIED);
  });

  it("a recorded file cannot be deleted, a loose upload can", async () => {
    const stored = path();
    await upload(accounting, stored);
    await add({ ...W9, storage_path: stored });
    expect(await drop(owner)).toBe(0);
    await upload(accounting, path());
    expect(await drop(accounting)).toBe(1);
  });
});
