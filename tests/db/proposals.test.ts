import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import en from "../../messages/en.json";
import ptBR from "../../messages/pt-BR.json";
import { buildProposalSnapshot, canonicalHash, linesHash, type ProposalSnapshot } from "../../src/lib/documents/snapshot";
import { depositAmount } from "../../src/lib/invoicing/calc";
import { generateToken, hashToken } from "../../src/lib/tokens";
import { asAnon, asService, asUser, createTestDb, createUser } from "./harness";

const DENIED = /permission denied|row-level security/i;
const FROZEN = /cannot be changed/i;

let db: PGlite;
let alice: string; // owner of org A
let bob: string; // owner of org B
let orgA: string;
let orgB: string;

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows;
const one = async (sql: string, params: unknown[] = []) => (await rows<{ id: string }>(sql, params))[0].id;

const createOrg = (userId: string, name: string) =>
  asUser(db, userId, () => one("select public.create_organization($1) as id", [name]));
const createJob = (userId: string, org: string) =>
  asUser(db, userId, async () => {
    const customer = await one("insert into public.contacts (organization_id, name) values ($1, 'Client') returning id", [org]);
    return one("insert into public.jobs (organization_id, customer_id, name) values ($1, $2, 'Job') returning id", [org, customer]);
  });

type LineSpec = [description: string, costType: string, cents: number, taxable: boolean];
const LINES: LineSpec[] = [
  ["LVP material", "material", 100000, true],
  ["LVP install", "labor", 50000, false],
];

const addEstimate = (org: string, job: string, lines: LineSpec[] = LINES) =>
  asService(db, async () => {
    const estimate = await one("insert into public.estimates (organization_id, job_id) values ($1, $2) returning id", [org, job]);
    for (const [sortOrder, [description, costType, cents, taxable]] of lines.entries()) {
      await db.query(
        `insert into public.estimate_lines (organization_id, estimate_id, cost_type, description, unit, qty_mode,
           manual_qty, qty, unit_cost_cents, markup_bp, unit_price_cents, cost_cents, price_cents, taxable, sort_order)
         values ($1, $2, $3, $4, 'each', 'manual', 1, 1, $5, 0, $5, $5, $5, $6, $7)`,
        [org, estimate, costType, description, cents, taxable, sortOrder],
      );
    }
    return estimate;
  });

const snapshotOf = (number: string, taxBp: number | null, lines: LineSpec[], language: "en" | "pt-BR", depositBp: number) =>
  buildProposalSnapshot({
    org: { name: "Org", address: null, phone: null, license: null, logoPath: null },
    customer: { name: "Client", address: null, email: null, phone: null },
    job: { name: "Job", address: null },
    estimate: { id: "e", number: "EST", version: 1 },
    areas: [],
    lines: lines.map(([description, , cents, taxable], sortOrder) => ({
      areaId: null, description, qty: 1, unit: "each" as const, unitPriceCents: cents, priceCents: cents, costCents: cents, taxable, sortOrder,
    })),
    number, language, issuedOn: "2026-12-02", validDays: 30, taxBp, depositBp, terms: null,
  });

interface Options {
  org?: string;
  job?: string;
  estimate?: string;
  lines?: LineSpec[];
  taxBp?: number | null;
  language?: "en" | "pt-BR";
  depositBp?: number;
  expiresIn?: string;
}

const insertProposal = (org: string, job: string, estimate: string, s: ProposalSnapshot, tokenHash: string, expiresIn = "30 days") =>
  one(
    `insert into public.proposals (organization_id, job_id, estimate_id, number, language, snapshot, document_hash, public_token_hash, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, now() + $9::interval) returning id`,
    [org, job, estimate, s.number, s.language, JSON.stringify(s), canonicalHash(s), tokenHash, expiresIn],
  );

/** A proposal created the way the server will: number, snapshot, hashes. */
const propose = async (o: Options = {}) => {
  const org = o.org ?? orgA;
  const job = o.job ?? (await createJob(alice, org));
  const lines = o.lines ?? LINES;
  const estimate = o.estimate ?? (await addEstimate(org, job, lines));
  const token = generateToken();
  const { proposal, snapshot } = await asService(db, async () => {
    const number = await one("select public.next_document_number($1, 'proposal') as id", [org]);
    const s = snapshotOf(number, o.taxBp === undefined ? 700 : o.taxBp, lines, o.language ?? "en", o.depositBp ?? 5000);
    return { proposal: await insertProposal(org, job, estimate, s, hashToken(token), o.expiresIn), snapshot: s };
  });
  return { org, job, estimate, proposal, snapshot, token, hash: hashToken(token) };
};

const call = <T = Record<string, string>>(sql: string, params: unknown[]) =>
  asService(db, async () => (await rows<{ r: T }>(sql, params))[0].r);
const accept = (hash: string, name = "Jane Client") =>
  call("select public.accept_proposal($1, $2, 'signatures/x.png', '203.0.113.7', 'Safari') as r", [hash, name]);
const decline = (hash: string, reason: string | null = "Too expensive") =>
  call("select public.decline_proposal($1, 'Jane Client', $2, '203.0.113.7', 'Safari') as r", [hash, reason]);

const statuses = async (p: { proposal: string; estimate: string; job: string }) =>
  (
    await rows(
      `select (select status from public.proposals where id = $1) as proposal,
              (select status from public.estimates where id = $2) as estimate,
              (select status from public.jobs where id = $3) as job`,
      [p.proposal, p.estimate, p.job],
    )
  )[0];

const made = async (job: string) =>
  (
    await rows(
      `select (select count(*)::int from public.budgets where job_id = $1) as budgets,
              (select count(*)::int from public.invoices where job_id = $1) as invoices,
              (select count(*)::int from public.signatures s join public.proposals p on p.id = s.document_id where p.job_id = $1) as signatures`,
      [job],
    )
  )[0];

beforeAll(async () => {
  db = await createTestDb();
  [alice, bob] = await Promise.all(["alice", "bob"].map((n) => createUser(db, `${n}@example.com`)));
  orgA = await createOrg(alice, "Org A");
  orgB = await createOrg(bob, "Org B");
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("proposals", () => {
  it("creating a proposal marks the estimate sent, which locks it", async () => {
    const p = await propose();
    expect(await statuses(p)).toMatchObject({ proposal: "sent", estimate: "sent" });
    await asUser(db, alice, async () => {
      await expect(db.query("update public.estimate_lines set price_cents = 1 where estimate_id = $1", [p.estimate])).rejects.toThrow(/only draft estimates/);
    });
  });

  it("refuses a snapshot that no longer matches the estimate lines", async () => {
    const job = await createJob(alice, orgA);
    const estimate = await addEstimate(orgA, job);
    const stale = snapshotOf("PRO-9001", null, [LINES[0]], "en", 5000);
    await asService(db, async () => {
      await expect(insertProposal(orgA, job, estimate, stale, hashToken(generateToken()))).rejects.toThrow(/does not match/);
    });
  });

  it("refuses an estimate of another job or organization", async () => {
    const p = await propose();
    const otherJob = await createJob(alice, orgA);
    const jobB = await createJob(bob, orgB);
    await asService(db, async () => {
      for (const [org, job] of [[orgA, otherJob], [orgB, jobB]]) {
        await expect(insertProposal(org, job, p.estimate, p.snapshot, hashToken(generateToken()))).rejects.toThrow(/does not match|foreign key/);
      }
    });
  });

  it("accept_proposal creates budget and deposit invoice", async () => {
    const p = await propose();
    const result = await accept(p.hash);
    expect(result.status).toBe("accepted");
    expect(await statuses(p)).toEqual({ proposal: "accepted", estimate: "approved", job: "sold" });
    expect(
      await rows("select job_id, estimate_id, contract_total_cents::int as total from public.budgets where id = $1", [result.budgetId]),
    ).toEqual([{ job_id: p.job, estimate_id: p.estimate, total: 157000 }]);
    expect(
      await rows("select description, cost_type, cost_cents::int as cost, price_cents::int as price from public.budget_lines where budget_id = $1 order by price_cents desc", [result.budgetId]),
    ).toEqual([
      { description: "LVP material", cost_type: "material", cost: 100000, price: 100000 },
      { description: "LVP install", cost_type: "labor", cost: 50000, price: 50000 },
    ]);
    // tax is split in proportion to the deposit
    expect(
      await rows("select kind, status, language, number like 'INV-%' as numbered, subtotal_cents::int as subtotal, tax_cents::int as tax, total_cents::int as total from public.invoices where id = $1", [result.invoiceId]),
    ).toEqual([{ kind: "deposit", status: "draft", language: "en", numbered: true, subtotal: 75000, tax: 3500, total: 78500 }]);
    expect(
      await rows("select description, qty::float8 as qty, amount_cents::int as amount from public.invoice_lines where invoice_id = $1", [result.invoiceId]),
    ).toEqual([{ description: `${en.documents.depositLine} - ${p.snapshot.number}`, qty: 1, amount: 75000 }]);
    expect(
      await rows("select organization_id, document_type, action, signer_name, signature_path, consent, ip, user_agent, document_hash from public.signatures where document_id = $1", [p.proposal]),
    ).toEqual([
      {
        organization_id: orgA, document_type: "proposal", action: "accepted", signer_name: "Jane Client",
        signature_path: "signatures/x.png", consent: true, ip: "203.0.113.7", user_agent: "Safari",
        document_hash: canonicalHash(p.snapshot),
      },
    ]);
  });

  it("deposit rounds like depositAmount and follows the document language", async () => {
    const lines: LineSpec[] = [["Work", "labor", 1000001, false]];
    const p = await propose({ lines, taxBp: null, language: "pt-BR" });
    const result = await accept(p.hash);
    expect(await rows("select total_cents::int as total, tax_cents::int as tax, language from public.invoices where id = $1", [result.invoiceId])).toEqual([
      { total: depositAmount(1000001, 5000), tax: 0, language: "pt-BR" },
    ]);
    expect(await rows("select description from public.invoice_lines where invoice_id = $1", [result.invoiceId])).toEqual([
      { description: `${ptBR.documents.depositLine} - ${p.snapshot.number}` },
    ]);
  });

  it("accept_proposal is idempotent", async () => {
    const p = await propose();
    expect((await accept(p.hash)).status).toBe("accepted");
    expect(await accept(p.hash)).toEqual({ status: "already_accepted" });
    expect(await decline(p.hash)).toEqual({ status: "invalid" });
    expect(await made(p.job)).toEqual({ budgets: 1, invoices: 1, signatures: 1 });
  });

  it("rejects expired/revoked", async () => {
    const expired = await propose({ expiresIn: "-1 minute" });
    const revoked = await propose();
    await asService(db, () => db.query("update public.proposals set status = 'revoked' where id = $1", [revoked.proposal]));
    for (const p of [expired, revoked]) {
      expect(await accept(p.hash)).toEqual({ status: "invalid" });
      expect(await decline(p.hash)).toEqual({ status: "invalid" });
      expect(await made(p.job)).toEqual({ budgets: 0, invoices: 0, signatures: 0 });
      expect((await statuses(p)).job).not.toBe("sold");
    }
    expect(await accept(hashToken(generateToken()))).toEqual({ status: "invalid" });
    // the raw token is not a key: only its hash is stored
    const live = await propose();
    expect(await accept(live.token)).toEqual({ status: "invalid" });
    expect(await rows("select id from public.proposals where public_token_hash = $1", [live.token])).toEqual([]);
  });

  it("accepting one proposal of a job revokes the others: one budget per job", async () => {
    const first = await propose();
    const second = await propose({ job: first.job });
    expect((await accept(second.hash)).status).toBe("accepted");
    expect(await accept(first.hash)).toEqual({ status: "invalid" });
    expect((await statuses(first)).proposal).toBe("revoked");
    const late = await propose({ job: first.job });
    expect(await accept(late.hash)).toEqual({ status: "invalid" });
    expect(await made(first.job)).toEqual({ budgets: 1, invoices: 1, signatures: 1 });
  });

  it("only one open proposal per estimate", async () => {
    const p = await propose();
    await expect(propose({ job: p.job, estimate: p.estimate })).rejects.toThrow(/unique constraint/i);
    await asService(db, () => db.query("update public.proposals set status = 'revoked' where id = $1", [p.proposal]));
    const again = await propose({ job: p.job, estimate: p.estimate });
    expect((await accept(again.hash)).status).toBe("accepted");
  });

  it("decline_proposal records the reason and creates nothing", async () => {
    const p = await propose();
    expect(await decline(p.hash)).toEqual({ status: "declined" });
    expect(await decline(p.hash)).toEqual({ status: "already_declined" });
    expect(await accept(p.hash)).toEqual({ status: "invalid" });
    expect(await statuses(p)).toMatchObject({ proposal: "declined", estimate: "rejected" });
    expect(await made(p.job)).toEqual({ budgets: 0, invoices: 0, signatures: 1 });
    expect(await rows("select action, consent, decline_reason from public.signatures where document_id = $1", [p.proposal])).toEqual([
      { action: "declined", consent: false, decline_reason: "Too expensive" },
    ]);
  });

  it("a blank signer changes nothing", async () => {
    const p = await propose();
    await expect(accept(p.hash, " ")).rejects.toThrow(/check constraint/i);
    expect(await made(p.job)).toEqual({ budgets: 0, invoices: 0, signatures: 0 });
    expect((await statuses(p)).proposal).toBe("sent");
  });

  it("authenticated and anon cannot execute accept_proposal", async () => {
    const p = await propose();
    for (const run of [
      (sql: string) => asUser(db, alice, () => db.query(sql, [p.hash])),
      (sql: string) => asAnon(db, () => db.query(sql, [p.hash])),
    ]) {
      await expect(run("select public.accept_proposal($1, 'Jane', 'x', 'ip', 'ua')")).rejects.toThrow(DENIED);
      await expect(run("select public.decline_proposal($1, 'Jane', 'no', 'ip', 'ua')")).rejects.toThrow(DENIED);
    }
    expect((await statuses(p)).proposal).toBe("sent");
  });

  it("snapshot unchanged after estimate edit", async () => {
    const p = await propose();
    const read = () => rows<{ snapshot: ProposalSnapshot; document_hash: string }>("select snapshot, document_hash from public.proposals where id = $1", [p.proposal]);
    const [before] = await read();
    await asUser(db, alice, async () => {
      const copy = await one("select public.duplicate_estimate($1) as id", [p.estimate]);
      await db.query("update public.estimate_lines set price_cents = 1, description = 'changed' where estimate_id = $1", [copy]);
    });
    const [after] = await read();
    expect(after).toEqual(before);
    expect(canonicalHash(after.snapshot)).toBe(after.document_hash);
  });

  it("the signed document cannot be rewritten, not even by the server", async () => {
    const p = await propose();
    await accept(p.hash);
    await asService(db, async () => {
      for (const set of [
        "snapshot = '{}'", `document_hash = '${"0".repeat(64)}'`, `public_token_hash = '${"1".repeat(64)}'`,
        "expires_at = now() + interval '1 year'", "status = 'sent'",
      ]) {
        await expect(db.query(`update public.proposals set ${set} where id = $1`, [p.proposal])).rejects.toThrow(FROZEN);
      }
      await db.query("update public.proposals set signed_pdf_path = 'a.pdf' where id = $1", [p.proposal]);
      await expect(db.query("update public.proposals set signed_pdf_path = 'b.pdf' where id = $1", [p.proposal])).rejects.toThrow(FROZEN);
      await expect(db.query("delete from public.proposals where id = $1", [p.proposal])).rejects.toThrow(FROZEN);
    });
  });

  it("signatures cannot be updated or deleted", async () => {
    const p = await propose();
    await accept(p.hash);
    const attempts = ["update public.signatures set signer_name = 'Other'", "delete from public.signatures", "truncate public.signatures"];
    for (const sql of attempts) {
      await expect(asUser(db, alice, () => db.query(sql))).rejects.toThrow(DENIED);
      await expect(asService(db, () => db.query(sql))).rejects.toThrow(DENIED);
    }
    // even the table owner is stopped
    await expect(db.query(attempts[0])).rejects.toThrow(FROZEN);
    await expect(db.query(attempts[1])).rejects.toThrow(FROZEN);
  });

  it("proposals isolated per org; users only read", async () => {
    const p = await propose();
    await accept(p.hash);
    await asUser(db, bob, async () => {
      expect(await rows("select id from public.proposals where organization_id = $1", [orgA])).toEqual([]);
      expect(await rows("select id from public.signatures where organization_id = $1", [orgA])).toEqual([]);
    });
    await asUser(db, alice, async () => {
      expect(await rows("select id from public.proposals where id = $1", [p.proposal])).toHaveLength(1);
      expect(await rows("select id from public.signatures where document_id = $1", [p.proposal])).toHaveLength(1);
      await expect(insertProposal(orgA, p.job, p.estimate, p.snapshot, hashToken(generateToken()))).rejects.toThrow(DENIED);
      await expect(db.query("update public.proposals set status = 'revoked' where id = $1", [p.proposal])).rejects.toThrow(DENIED);
      await expect(db.query("insert into public.signatures (organization_id, document_type, document_id, action, signer_name, consent, document_hash) values ($1, 'proposal', $2, 'declined', 'x y', false, 'h')", [orgA, p.proposal])).rejects.toThrow(DENIED);
    });
    for (const table of ["proposals", "signatures"]) {
      await expect(asAnon(db, () => db.query(`select * from public.${table}`))).rejects.toThrow(DENIED);
    }
  });
});

describe("issue_proposal", () => {
  const issue = (userId: string, estimate: string, s: ProposalSnapshot, tokenHash: string) =>
    asUser(db, userId, () =>
      one("select public.issue_proposal($1, $2, $3, $4, now() + interval '30 days') as id", [estimate, JSON.stringify(s), canonicalHash(s), tokenHash]),
    );
  const proposalsOf = (job: string) =>
    rows("select id, status from public.proposals where job_id = $1 order by created_at", [job]);
  const nextSnapshot = async (lines: LineSpec[] = LINES) => {
    const number = await asService(db, () => one("select public.next_document_number($1, 'proposal') as id", [orgA]));
    return snapshotOf(number, 700, lines, "en", 5000);
  };

  it("issue_proposal revokes the open proposal and inserts the new one", async () => {
    const p = await propose();
    const id = await issue(alice, p.estimate, await nextSnapshot(), hashToken(generateToken()));
    expect(await proposalsOf(p.job)).toEqual([{ id: p.proposal, status: "revoked" }, { id, status: "sent" }]);
    expect(await rows("select organization_id, estimate_id, language, created_by from public.proposals where id = $1", [id])).toEqual([
      { organization_id: orgA, estimate_id: p.estimate, language: "en", created_by: alice },
    ]);
  });

  it("issue_proposal keeps old link when insert fails", async () => {
    const p = await propose();
    await expect(issue(alice, p.estimate, await nextSnapshot([LINES[0]]), hashToken(generateToken()))).rejects.toThrow(/does not match/);
    expect(await proposalsOf(p.job)).toEqual([{ id: p.proposal, status: "sent" }]);
    expect((await accept(p.hash)).status).toBe("accepted");
  });

  it("same subtotal but edited description is rejected", async () => {
    const job = await createJob(alice, orgA);
    const estimate = await addEstimate(orgA, job);
    const seen = await nextSnapshot();
    await asService(db, () => db.query("update public.estimate_lines set description = 'LVP removal' where estimate_id = $1 and sort_order = 1", [estimate]));
    await expect(issue(alice, estimate, seen, hashToken(generateToken()))).rejects.toThrow(/does not match/);
    expect(await proposalsOf(job)).toEqual([]);
    const unhashed = { ...seen, linesHash: undefined } as unknown as ProposalSnapshot;
    await expect(issue(alice, estimate, unhashed, hashToken(generateToken()))).rejects.toThrow(/does not match/);
  });

  it("issue_proposal refuses another company, anon and an unknown estimate", async () => {
    const p = await propose();
    const s = await nextSnapshot();
    await expect(issue(bob, p.estimate, s, hashToken(generateToken()))).rejects.toThrow(/permission denied/);
    await expect(issue(alice, p.job, s, hashToken(generateToken()))).rejects.toThrow(/permission denied/);
    await expect(
      asAnon(db, () => db.query("select public.issue_proposal($1, '{}', 'x', 'y', now())", [p.estimate])),
    ).rejects.toThrow(DENIED);
    expect(await proposalsOf(p.job)).toEqual([{ id: p.proposal, status: "sent" }]);
  });
});

describe("lines_hash", () => {
  it("lines_hash equals lib canonicalHash", async () => {
    const lines = [
      { description: 'Quote " back \\ slash / tab\t new\nline \r \b \f \u0001 \u001f \u007f \u2028', qty: 1, unit: "each", unitPriceCents: 0 },
      { description: "Piso de madeira — instalação 😀 <b>&", qty: 1234.5, unit: "sqft", unitPriceCents: 9_000_000_000_000 },
      { description: "  spaces kept  ", qty: 0.001, unit: "lf", unitPriceCents: 7 },
      { description: "Zero", qty: 0, unit: "each", unitPriceCents: 100 },
    ] as const;
    // numeric(12,3), as the columns send it: trailing zeros must not change the hash
    const [{ r }] = await rows<{ r: string }>(
      `select public.lines_hash(jsonb_agg(jsonb_set(e.line, '{qty}', to_jsonb((e.line ->> 'qty')::numeric(12,3))) order by e.n)) as r
       from jsonb_array_elements($1::jsonb) with ordinality as e (line, n)`,
      [JSON.stringify(lines)],
    );
    expect(r).toBe(linesHash(lines));
    expect(r).toBe(canonicalHash(lines.map(({ description, qty, unit, unitPriceCents }) => ({ description, qty, unit, unitPriceCents }))));
    expect(await rows("select public.lines_hash('[]') as r")).toEqual([{ r: canonicalHash([]) }]);
  });
});

describe("create_final_invoice", () => {
  const bill = (userId: string, org: string, job: string) =>
    asUser(db, userId, () => one("select public.create_final_invoice($1, $2) as id", [org, job]));
  const sold = async (o: Options = {}) => {
    const p = await propose(o);
    const { invoiceId } = await accept(p.hash);
    return { ...p, deposit: invoiceId };
  };

  it("bills the rest of the contract and of the signed tax, computed by the database", async () => {
    // contract 157000 with 7000 of tax; a 50.001% deposit leaves an odd rest
    const p = await sold({ depositBp: 5001, language: "pt-BR" });
    const invoice = await bill(alice, p.org, p.job);
    const [deposit] = await rows<{ total: number; tax: number }>(
      "select total_cents::int as total, tax_cents::int as tax from public.invoices where id = $1", [p.deposit]);
    expect(
      await rows("select kind, status, language, number like 'INV-%' as numbered, subtotal_cents::int as subtotal, tax_cents::int as tax, total_cents::int as total, created_by from public.invoices where id = $1", [invoice]),
    ).toEqual([
      {
        kind: "final", status: "draft", language: "pt-BR", numbered: true,
        subtotal: 157000 - deposit.total - (7000 - deposit.tax), tax: 7000 - deposit.tax, total: 157000 - deposit.total, created_by: alice,
      },
    ]);
    expect(
      await rows("select description, qty::float8 as qty, unit_price_cents::int as price, amount_cents::int as amount from public.invoice_lines where invoice_id = $1", [invoice]),
    ).toEqual([
      {
        description: `${ptBR.documents.finalLine} - ${p.snapshot.number}`, qty: 1,
        price: 157000 - deposit.total - (7000 - deposit.tax), amount: 157000 - deposit.total - (7000 - deposit.tax),
      },
    ]);
    await expect(bill(alice, p.org, p.job)).rejects.toThrow(/finalExists/);
  });

  it("uses the English line text", async () => {
    const p = await sold();
    const invoice = await bill(alice, p.org, p.job);
    expect(await rows("select description from public.invoice_lines where invoice_id = $1", [invoice])).toEqual([
      { description: `${en.documents.finalLine} - ${p.snapshot.number}` },
    ]);
  });

  it("refuses a job without a deposit and a contract with nothing left", async () => {
    await expect(bill(alice, orgA, await createJob(alice, orgA))).rejects.toThrow(/noDeposit/);
    const p = await sold({ depositBp: 10000 });
    await expect(bill(alice, p.org, p.job)).rejects.toThrow(/nothingLeft/);
  });

  it("refuses another company", async () => {
    const p = await sold();
    await expect(bill(bob, p.org, p.job)).rejects.toThrow(/permission denied/);
    await expect(bill(bob, orgB, p.job)).rejects.toThrow(/noDeposit/);
  });
});
