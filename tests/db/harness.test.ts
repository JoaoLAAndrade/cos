import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asAnon, asService, asUser, createTestDb, createUser } from "./harness";

describe("test database harness", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createTestDb();
    await db.exec(`
      create table public.locked (id int);
      alter table public.locked enable row level security;
      create policy locked_none on public.locked using (false);
      insert into public.locked values (1);
    `);
  }, 60_000);

  afterAll(async () => {
    await db.close();
  });

  it("pglite supports roles and RLS", async () => {
    const user = await createUser(db, "harness@example.com");
    const rows = await asUser(db, user, async () => {
      const who = await db.query<{ role: string; uid: string }>(
        "select current_user as role, auth.uid() as uid",
      );
      expect(who.rows[0]).toEqual({ role: "authenticated", uid: user });
      return (await db.query("select * from public.locked")).rows;
    });
    expect(rows).toHaveLength(0);
  });

  it("anon has no uid and service_role bypasses RLS", async () => {
    await asAnon(db, async () => {
      const r = await db.query<{ role: string; uid: string | null }>(
        "select current_user as role, auth.uid() as uid",
      );
      expect(r.rows[0]).toEqual({ role: "anon", uid: null });
    });
    await asService(db, async () => {
      expect((await db.query("select * from public.locked")).rows).toHaveLength(1);
    });
  });

  it("restores the superuser after a failing callback", async () => {
    const user = await createUser(db, "boom@example.com");
    await expect(
      asUser(db, user, () => db.query("select * from public.no_such_table")),
    ).rejects.toThrow();
    const r = await db.query<{ super: boolean; uid: string | null }>(
      "select current_user not in ('anon','authenticated','service_role') as super, auth.uid() as uid",
    );
    expect(r.rows[0]).toEqual({ super: true, uid: null });
  });
});
