import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asAnon, asService, asUser, createTestDb, createUser } from "./harness";

let db: PGlite;
let member: string;
let stranger: string;
let org: string;

beforeAll(async () => {
  db = await createTestDb();
  member = await createUser(db, "member@x.com");
  stranger = await createUser(db, "stranger@x.com");
  org = (await db.query<{ id: string }>("insert into public.organizations (name) values ('A') returning id")).rows[0].id;
  await db.query("insert into public.memberships (organization_id, user_id, role) values ($1, $2, 'owner')", [org, member]);
  await asService(db, () =>
    db.query("insert into storage.objects (bucket_id, name) values ('signatures', $1), ('documents', $1)", [`${org}/job/file`]),
  );
});

const count = async () => (await db.query<{ n: number }>("select count(*)::int as n from storage.objects")).rows[0].n;

describe("signature and document buckets", () => {
  it("are private", async () => {
    const r = await db.query("select id, public from storage.buckets where id in ('signatures', 'documents') order by id");
    expect(r.rows).toEqual([{ id: "documents", public: false }, { id: "signatures", public: false }]);
  });

  it("are read by members of the company only", async () => {
    expect(await asUser(db, member, count)).toBe(2);
    expect(await asUser(db, stranger, count)).toBe(0);
    expect(await asAnon(db, count)).toBe(0);
  });

  it("are written by the server only", async () => {
    for (const bucket of ["signatures", "documents"]) {
      await expect(
        asUser(db, member, () => db.query("insert into storage.objects (bucket_id, name) values ($1, $2)", [bucket, `${org}/job/other`])),
      ).rejects.toThrow(/row-level security/);
    }
    await asUser(db, member, () => db.query("delete from storage.objects"));
    expect(await count()).toBe(2);
  });
});
