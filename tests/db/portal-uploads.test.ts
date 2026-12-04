// What a sub sends through the portal: bills, W-9 and COI (spec §7.6, §9 item 7).
// The actions run for real against the test database; only the network edges
// (Supabase client) are replaced.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { generateToken, hashToken } from "../../src/lib/tokens";
import { asAnon, asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;

let db: PGlite;
const stored: { bucket: string; path: string; type: string }[] = [];

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Map() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("../../src/lib/supabase/admin", () => ({ createAdminSupabase: () => admin() }));

/** The service role client, as far as the portal uploads use it. */
function admin() {
  const run = async <T>(sql: string, params: unknown[]) => asService(db, async () => (await db.query<T>(sql, params)).rows);
  const answer = async <T>(work: () => Promise<T>) => {
    try {
      return { data: await work(), error: null };
    } catch (e) {
      return { data: null, error: { message: (e as Error).message } };
    }
  };
  return {
    rpc: (name: string, args: Record<string, unknown>) => {
      const names = Object.keys(args);
      return answer(async () => {
        const [row] = await run<{ r: unknown }>(`select public.${name}(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")}) as r`, Object.values(args));
        return row.r;
      });
    },
    from(table: string) {
      const where: string[] = [];
      const params: unknown[] = [];
      let deleting = false;
      const rows = () => run(`${deleting ? "delete" : "select *"} from public.${table} where ${where.join(" and ")}${deleting ? " returning *" : ""}`, params);
      const query = {
        select: () => query,
        delete: () => ((deleting = true), query),
        eq(column: string, value: unknown) {
          where.push(`${column} = $${params.push(value)}`);
          return query;
        },
        in(column: string, values: unknown[]) {
          where.push(`${column}::text = any($${params.push(values)})`);
          return query;
        },
        limit: () => query,
        maybeSingle: () => answer(async () => (await rows())[0] ?? null),
        then: (resolve: (value: unknown) => unknown) => answer(rows).then(resolve),
        insert(values: Record<string, unknown>) {
          const names = Object.keys(values);
          const done = answer(
            async () => (await run(`insert into public.${table} (${names.join(", ")}) values (${names.map((_, i) => `$${i + 1}`).join(", ")}) returning *`, Object.values(values)))[0],
          );
          return { select: () => ({ single: () => done }), then: (resolve: (value: unknown) => unknown) => done.then(resolve) };
        },
      };
      return query;
    },
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, _body: unknown, options: { contentType: string }) => (stored.push({ bucket, path, type: options.contentType }), { error: null }),
        remove: async (paths: string[]) => {
          for (const path of paths) stored.splice(stored.findIndex((s) => s.path === path), 1);
          return { error: null };
        },
      }),
    },
  };
}

let owner: string, field: string;
let org: string, job: string, otherJob: string, subA: string, subB: string, depot: string;
let poA: string, poB: string, poDepot: string;

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;

async function issue(contact: string) {
  const token = generateToken();
  await asUser(db, owner, () => db.query("select public.issue_portal_link($1, $2)", [contact, hashToken(token)]));
  const [link] = await rows<{ id: string }>("select id from public.vendor_portal_links where token_hash = $1", [hashToken(token)]);
  return { token, linkId: link.id };
}
const allowed = (link: string) => asService(db, async () => (await rows<{ r: boolean }>("select public.portal_upload_allowed($1, 1) as r", [link]))[0].r);

const sentPo = (contact: string, onJob: string) =>
  asService(db, async () => {
    const po = await one("insert into public.purchase_orders (organization_id, job_id, contact_id) values ($1, $2, $3) returning id", [org, onJob, contact]);
    await db.query("update public.purchase_orders set status = 'sent', snapshot = '{}', document_hash = $2, issued_on = '2026-12-03' where id = $1", [po, "a".repeat(64)]);
    return po;
  });

beforeAll(async () => {
  db = await createTestDb();
  [owner, field] = await Promise.all(["owner", "field"].map((n) => createUser(db, `${n}@example.com`)));
  org = await asUser(db, owner, () => one("select public.create_organization('A') as id"));
  await asService(db, async () => {
    await db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, 'field')", [field, org]);
    const contact = (type: string, name: string) => one("insert into public.contacts (organization_id, type, name) values ($1, $2, $3) returning id", [org, type, name]);
    subA = await contact("sub", "Sub A");
    subB = await contact("sub", "Sub B");
    depot = await contact("vendor", "Depot");
    const customer = await contact("customer", "Client");
    const newJob = (name: string) => one("insert into public.jobs (organization_id, customer_id, name, status) values ($1, $2, $3, 'sold') returning id", [org, customer, name]);
    job = await newJob("Job");
    otherJob = await newJob("Other job");
  });
  poA = await sentPo(subA, job);
  poB = await sentPo(subB, otherJob);
  poDepot = await sentPo(depot, job);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

beforeEach(() => {
  stored.length = 0;
});

const PDF = Buffer.from("%PDF-1.4\n%%EOF\n");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
// the original name carries a TIN on purpose: it must go nowhere
const file = (bytes: Buffer = PDF, type = "application/pdf") => new File([new Uint8Array(bytes)], "w9 123-45-6789.pdf", { type });

function form(values: Record<string, string>, upload: File | null = file()) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  if (upload) data.set("file", upload);
  return data;
}
const billForm = (against: string, upload?: File | null, more: Record<string, string> = {}) =>
  form({ against, vendorRef: "INV-7", billDate: "2026-12-01", amount: "1,250.00", ...more }, upload);
const coiForm = (upload?: File | null) => form({ kind: "coi", coverage: "general_liability", expiresOn: "2027-12-01", insurer: "Acme" }, upload);
const w9Form = (more: Record<string, string> = {}) => form({ kind: "w9", legalName: "Sub A LLC", taxClassification: "llc_s", tinType: "ein", tinLast4: "4321", ...more });

const actions = () => import("../../src/app/v/[token]/actions");
const bills = () => rows<Record<string, unknown>>("select * from public.bills order by created_at");
const docs = () => rows<Record<string, unknown>>("select * from public.contact_compliance_documents order by created_at");
const count = async () => ({ bills: (await bills()).length, docs: (await docs()).length, files: (await rows("select 1 from public.files")).length, stored: stored.length });

describe("portal_upload_allowed", () => {
  it("21st upload of the day is rejected", async () => {
    const { token, linkId } = await issue(subA);
    for (let i = 0; i < 20; i++) expect(await allowed(linkId)).toBe(true);
    expect(await allowed(linkId)).toBe(false);

    const before = await count();
    const { submitPortalBill, submitPortalCompliance } = await actions();
    expect(await submitPortalBill(token, billForm(`po:${poA}`))).toEqual({ ok: false, error: "uploadLimit" });
    expect(await submitPortalCompliance(token, coiForm())).toEqual({ ok: false, error: "uploadLimit" });
    expect(await count()).toEqual(before);
  });

  it("starts again on the next New York day", async () => {
    const { linkId } = await issue(subA);
    await asService(db, () =>
      db.query("update public.vendor_portal_links set upload_count = 20, upload_day = (now() at time zone 'America/New_York')::date - 1 where id = $1", [linkId]),
    );
    expect(await allowed(linkId)).toBe(true);
    expect(await rows("select upload_count from public.vendor_portal_links where id = $1", [linkId])).toEqual([{ upload_count: 1 }]);
  });

  it("is the server's alone, and a dead link gets nothing", async () => {
    const { linkId } = await issue(subA);
    for (const by of [owner, field]) {
      await expect(asUser(db, by, () => db.query("select public.portal_upload_allowed($1, 1)", [linkId]))).rejects.toThrow(DENIED);
    }
    await expect(asAnon(db, () => db.query("select public.portal_upload_allowed($1, 1)", [linkId]))).rejects.toThrow(DENIED);
    await expect(asUser(db, owner, () => db.query("update public.vendor_portal_links set upload_count = 0"))).rejects.toThrow(DENIED);
    await issue(subA);
    expect(await allowed(linkId)).toBe(false);
  });
});

describe("submitPortalBill", () => {
  it("files a bill against an own order, waiting for approval, under a generated name", async () => {
    const { token } = await issue(subA);
    const { submitPortalBill } = await actions();
    expect(await submitPortalBill(token, billForm(`po:${poA}`, file(PNG, "application/pdf")))).toEqual({ ok: true });
    const bill = (await bills()).at(-1)!;
    expect(bill).toMatchObject({ organization_id: org, job_id: job, contact_id: subA, purchase_order_id: poA, source: "portal", status: "submitted", cost_type: "subcontractor", vendor_ref: "INV-7" });
    expect(Number(bill.amount_cents)).toBe(125_000);
    // the type comes from the bytes, not from what the browser claims
    expect(stored).toEqual([{ bucket: "job-files", path: expect.stringMatching(new RegExp(`^${org}/${job}/[0-9a-f-]{36}\\.png$`)), type: "image/png" }]);
    expect(await rows("select storage_path, mime_type, uploaded_by, daily_log_id from public.files where id = $1", [bill.file_id])).toEqual([
      { storage_path: stored[0].path, mime_type: "image/png", uploaded_by: null, daily_log_id: null },
    ]);
  });

  it("takes a bill without an order only on a job where the contact has one", async () => {
    const { token } = await issue(depot);
    const { submitPortalBill } = await actions();
    const before = await count();
    expect(await submitPortalBill(token, billForm(`job:${otherJob}`))).toEqual({ ok: false, error: "invalidLink" });
    expect(await count()).toEqual(before);
    expect(await submitPortalBill(token, billForm(`job:${job}`))).toEqual({ ok: true });
    expect((await bills()).at(-1)).toMatchObject({ job_id: job, contact_id: depot, purchase_order_id: null, cost_type: "material" });
    expect(poDepot).toBeTruthy();
  });

  it("portal bill for foreign PO is rejected", async () => {
    const { token } = await issue(subA);
    const { submitPortalBill } = await actions();
    const before = await count();
    for (const against of [`po:${poB}`, `po:${poDepot}`, `job:${otherJob}`]) {
      expect(await submitPortalBill(token, billForm(against)), against).toEqual({ ok: false, error: "invalidLink" });
    }
    // ids typed into the form besides the choice are not read
    expect(await submitPortalBill(token, billForm("", file(), { jobId: otherJob, contactId: subB }))).toEqual({ ok: false, error: "againstRequired" });
    expect(await submitPortalBill(generateToken(), billForm(`po:${poA}`))).toEqual({ ok: false, error: "invalidLink" });
    expect(await count()).toEqual(before);
  });

  it("6 MB file is rejected", async () => {
    const { token, linkId } = await issue(subA);
    const { submitPortalBill, submitPortalCompliance } = await actions();
    const before = await count();
    const big = file(Buffer.concat([PDF, Buffer.alloc(6 * 1024 * 1024)]));
    expect(await submitPortalBill(token, billForm(`po:${poA}`, big))).toEqual({ ok: false, error: "fileTooLarge" });
    expect(await submitPortalCompliance(token, coiForm(big))).toEqual({ ok: false, error: "fileTooLarge" });
    expect(await count()).toEqual(before);
    expect(await rows("select upload_count from public.vendor_portal_links where id = $1", [linkId])).toEqual([{ upload_count: 0 }]);
  });

  it("takes PDF, JPG and PNG only, whatever the file claims to be", async () => {
    const { token } = await issue(subA);
    const { submitPortalBill, submitPortalCompliance } = await actions();
    const before = await count();
    for (const bad of [Buffer.from("<svg onload=alert(1)>"), Buffer.from("MZ\x90\x00"), Buffer.from("RIFF0000WEBP")]) {
      expect(await submitPortalBill(token, billForm(`po:${poA}`, file(bad)))).toEqual({ ok: false, error: "fileType" });
      expect(await submitPortalCompliance(token, coiForm(file(bad)))).toEqual({ ok: false, error: "fileType" });
    }
    for (const missing of [null, file(Buffer.alloc(0))]) {
      expect(await submitPortalBill(token, billForm(`po:${poA}`, missing))).toEqual({ ok: false, error: "fileRequired" });
    }
    expect(await count()).toEqual(before);
  });

  it("checks the number, the date and the amount", async () => {
    const { token } = await issue(subA);
    const { submitPortalBill } = await actions();
    const send = (more: Record<string, string>) => submitPortalBill(token, billForm(`po:${poA}`, file(), more));
    expect(await send({ vendorRef: " " })).toEqual({ ok: false, error: "numberRequired" });
    expect(await send({ billDate: "yesterday" })).toEqual({ ok: false, error: "invalidDate" });
    expect(await send({ amount: "0" })).toEqual({ ok: false, error: "nonPositive" });
    expect(stored).toEqual([]);
  });

  it("leaves nothing behind when the database refuses the bill", async () => {
    const { token } = await issue(subA);
    const { submitPortalBill } = await actions();
    await db.exec("create function public.refuse_bill() returns trigger language plpgsql as $$ begin raise exception 'no'; end $$; create trigger refuse_bill before insert on public.bills for each row execute function public.refuse_bill();");
    const before = await count();
    expect(await submitPortalBill(token, billForm(`po:${poA}`))).toEqual({ ok: false, error: "generic" });
    expect(await count()).toEqual(before);
    await db.exec("drop trigger refuse_bill on public.bills; drop function public.refuse_bill();");
  });
});

describe("submitPortalCompliance", () => {
  it("files a W-9 and a COI of the link's contact, waiting for review, and neither pays the sub", async () => {
    const { token } = await issue(subA);
    const { submitPortalCompliance } = await actions();
    expect(await submitPortalCompliance(token, w9Form({ contactId: subB, status: "accepted", receivedOn: "2020-01-01" }))).toEqual({ ok: true });
    expect(await submitPortalCompliance(token, coiForm())).toEqual({ ok: true });
    const mine = (await docs()).filter((d) => d.contact_id === subA);
    expect(mine.map((d) => [d.kind, d.source, d.status])).toEqual([["w9", "portal", "pending_review"], ["coi", "portal", "pending_review"]]);
    expect((mine[0].received_on as Date).getFullYear()).toBeGreaterThan(2025);
    expect((await docs()).filter((d) => d.contact_id === subB)).toEqual([]);
    expect(stored.map((s) => s.bucket)).toEqual(["compliance", "compliance"]);
    for (const s of stored) expect(s.path).toMatch(new RegExp(`^${org}/${subA}/[0-9a-f-]{36}\\.pdf$`));
    // the file name had a TIN: it is nowhere
    expect(JSON.stringify([await docs(), stored])).not.toMatch(/123-45-6789/);
    expect(await rows("select public.sub_payable_on($1, '2026-12-03') as r", [subA])).toEqual([{ r: false }]);
  });

  it("never takes a full TIN", async () => {
    const { token } = await issue(subA);
    const { submitPortalCompliance } = await actions();
    const before = await count();
    expect(await submitPortalCompliance(token, w9Form({ tinLast4: "123456789" }))).toEqual({ ok: false, error: "tinLast4" });
    expect(await submitPortalCompliance(token, w9Form({ legalName: "Ana 123-45-6789" }))).toEqual({ ok: false, error: "fullTin" });
    expect(await submitPortalCompliance(token, w9Form({ businessName: "12-3456789" }))).toEqual({ ok: false, error: "fullTin" });
    expect(await count()).toEqual(before);
  });

  it("a revoked or made-up token files nothing", async () => {
    const { token } = await issue(subA);
    await issue(subA);
    const { submitPortalCompliance } = await actions();
    const before = await count();
    for (const bad of [token, generateToken(), "x"]) {
      expect(await submitPortalCompliance(bad, coiForm())).toEqual({ ok: false, error: "invalidLink" });
    }
    expect(await count()).toEqual(before);
  });
});
