// One block per finding of docs/reviews/2026-12-03-auditoria-fase-1.md.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;

let db: PGlite;
let alice: string; // owner of org A
let admin: string;
let field: string;
let other: string; // second field member
let org: string;
let job: string;
let job2: string;

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const affected = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).affectedRows ?? 0;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;

const createJob = () =>
  asUser(db, alice, async () => {
    const customer = await one("insert into public.contacts (organization_id, name) values ($1, 'C') returning id", [org]);
    return one("insert into public.jobs (organization_id, customer_id, name) values ($1, $2, 'J') returning id", [org, customer]);
  });
const addInvoice = (jobId: string, kind: string) =>
  asService(db, () =>
    one(
      "insert into public.invoices (organization_id, job_id, kind, subtotal_cents, tax_cents, total_cents) values ($1, $2, $3, 1000, 0, 1000) returning id",
      [org, jobId, kind],
    ),
  );
const path = (jobId: string) => `${org}/${jobId}/${crypto.randomUUID()}.jpg`;
const addFile = (userId: string, jobId: string) =>
  asUser(db, userId, () =>
    one(
      "insert into public.files (organization_id, job_id, storage_path, mime_type, size_bytes) values ($1, $2, $3, 'image/jpeg', 100) returning id",
      [org, jobId, path(jobId)],
    ),
  );

beforeAll(async () => {
  db = await createTestDb();
  [alice, admin, field, other] = await Promise.all(["alice", "admin", "field", "other"].map((n) => createUser(db, `${n}@example.com`)));
  org = await asUser(db, alice, () => one("select public.create_organization('A') as id"));
  await asService(db, () =>
    db.query(
      "insert into public.memberships (user_id, organization_id, role) values ($1, $4, 'admin'), ($2, $4, 'field'), ($3, $4, 'field')",
      [admin, field, other, org],
    ),
  );
  job = await createJob();
  job2 = await createJob();
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("MEDIO-1: one company per sign-up", () => {
  it("create_organization refuses whoever already belongs to a company", async () => {
    for (const user of [alice, field]) {
      await expect(asUser(db, user, () => one("select public.create_organization('Again') as id"))).rejects.toThrow(/already belongs/);
    }
    const fresh = await createUser(db, "fresh@example.com");
    await expect(asUser(db, fresh, () => one("select public.create_organization('Fresh') as id"))).resolves.toBeTruthy();
  });
});

describe("MEDIO-2: invoice money is written by the server only", () => {
  it("users cannot create invoices or lines, nor change or remove their amounts", async () => {
    const invoice = await addInvoice(job, "deposit");
    const line = await asService(db, () =>
      one(
        "insert into public.invoice_lines (organization_id, invoice_id, description, unit_price_cents, amount_cents) values ($1, $2, 'D', 1000, 1000) returning id",
        [org, invoice],
      ),
    );
    await asUser(db, alice, async () => {
      const attempts = [
        "insert into public.invoices (organization_id, job_id, kind) values ($1, $2, 'final')",
        "update public.invoices set total_cents = 1, subtotal_cents = 1 where organization_id = $1 and job_id = $2",
        "update public.invoices set tax_cents = 0 where organization_id = $1 and job_id = $2",
      ];
      for (const sql of attempts) await expect(db.query(sql, [org, job])).rejects.toThrow(DENIED);
      await expect(
        db.query("insert into public.invoice_lines (organization_id, invoice_id, description, unit_price_cents, amount_cents) values ($1, $2, 'x', 1, 1)", [org, invoice]),
      ).rejects.toThrow(DENIED);
      for (const set of ["amount_cents = 1", "unit_price_cents = 1", "qty = 2"]) {
        await expect(db.query(`update public.invoice_lines set ${set} where id = $1`, [line])).rejects.toThrow(DENIED);
      }
      await expect(db.query("delete from public.invoice_lines where id = $1", [line])).rejects.toThrow(DENIED);
      expect(await affected("update public.invoices set due_date = '2027-01-01' where id = $1", [invoice])).toBe(1);
    });
  });
});

describe("BAIXO-2: numbers cannot be burned", () => {
  it("a member cannot call the counter, and documents still get numbered", async () => {
    await expect(asUser(db, alice, () => rows("select public.next_document_number($1, 'invoice')", [org]))).rejects.toThrow(DENIED);
    const estimate = await asUser(db, alice, () => one("insert into public.estimates (organization_id, job_id) values ($1, $2) returning id", [org, job]));
    expect((await rows<{ number: string }>("select number from public.estimates where id = $1", [estimate]))[0].number).toMatch(/^EST-\d+$/);
  });
});

describe("BAIXO-3: duplicate_estimate", () => {
  it("recognises the server by its token", async () => {
    const estimate = await asUser(db, alice, () => one("insert into public.estimates (organization_id, job_id) values ($1, $2) returning id", [org, job]));
    await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ role: "service_role" })]);
    try {
      await expect(one("select public.duplicate_estimate($1) as id", [estimate])).resolves.toBeTruthy();
    } finally {
      await db.query("select set_config('request.jwt.claims', '', false)");
    }
  });
});

describe("BAIXO-6: discarding the receipt of a refused expense", () => {
  const discard = (userId: string, jobId: string, file: string) =>
    asUser(db, userId, async () => (await rows<{ p: string | null }>("select public.discard_receipt($1, $2, $3) as p", [org, jobId, file]))[0].p);
  const exists = async (file: string) => (await rows("select id from public.files where id = $1", [file])).length === 1;

  it("removes the caller's fresh loose upload and returns its path", async () => {
    const file = await addFile(field, job);
    expect(await discard(field, job, file)).toMatch(new RegExp(`^${org}/${job}/`));
    expect(await exists(file)).toBe(false);
  });

  it("keeps a file of another job, another person, a daily log, an expense or an old one", async () => {
    const otherJob = await addFile(alice, job2);
    const someoneElses = await addFile(field, job);
    const photo = await addFile(alice, job);
    const used = await addFile(alice, job);
    const old = await addFile(alice, job);
    await asService(db, async () => {
      const log = await one("insert into public.daily_logs (organization_id, job_id, log_date, body) values ($1, $2, '2026-12-03', 'n') returning id", [org, job]);
      await db.query("update public.files set daily_log_id = $1 where id = $2", [log, photo]);
      await db.query(
        "insert into public.job_expenses (organization_id, job_id, spent_on, cost_type, description, amount_cents, receipt_file_id) values ($1, $2, '2026-12-03', 'material', 'x', 1, $3)",
        [org, job, used],
      );
      await db.query("update public.files set created_at = now() - interval '1 hour' where id = $1", [old]);
    });
    for (const file of [otherJob, someoneElses, photo, used, old]) {
      expect(await discard(alice, job, file)).toBeNull();
      expect(await exists(file)).toBe(true);
    }
  });
});

describe("BAIXO-7: loose objects in job-files", () => {
  const upload = (userId: string, name: string) =>
    asUser(db, userId, () => db.query("insert into storage.objects (bucket_id, name) values ('job-files', $1)", [name]));
  const remove = (userId: string, name: string) => asUser(db, userId, () => affected("delete from storage.objects where name = $1", [name]));

  it("only the uploader or a manager removes one", async () => {
    const mine = path(job);
    const theirs = path(job);
    await upload(field, mine);
    await upload(field, theirs);
    expect(await remove(other, mine)).toBe(0);
    expect(await remove(field, mine)).toBe(1);
    expect(await remove(admin, theirs)).toBe(1);
  });
});

describe("BAIXO-9: contract invoices stay", () => {
  it("not even the owner deletes a draft deposit; a draft final can go", async () => {
    const deposit = await addInvoice(job2, "deposit");
    const final = await addInvoice(job2, "final");
    await asUser(db, alice, async () => {
      expect(await affected("delete from public.invoices where id = $1", [deposit])).toBe(0);
      expect(await affected("delete from public.invoices where id = $1", [final])).toBe(1);
    });
  });
});
