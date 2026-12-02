import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const shimPath = fileURLToPath(new URL("./supabase-shim.sql", import.meta.url));
const migrationsDir = fileURLToPath(new URL("../../supabase/migrations/", import.meta.url));

/** In-memory Postgres with the Supabase shim and every migration applied in order. */
export async function createTestDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(readFileSync(shimPath, "utf8"));
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    await db.exec(readFileSync(`${migrationsDir}/${file}`, "utf8"));
  }
  return db;
}

export async function createUser(db: PGlite, email: string): Promise<string> {
  const r = await db.query<{ id: string }>(
    "insert into auth.users (email) values ($1) returning id",
    [email],
  );
  return r.rows[0].id;
}

type DbRole = "anon" | "authenticated" | "service_role";

async function asRole<T>(
  db: PGlite,
  role: DbRole,
  claims: Record<string, string>,
  fn: () => Promise<T>,
): Promise<T> {
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)]);
  await db.exec(`set role ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claims', '', false)");
  }
}

export function asUser<T>(db: PGlite, userId: string, fn: () => Promise<T>): Promise<T> {
  return asRole(db, "authenticated", { sub: userId, role: "authenticated" }, fn);
}

export function asAnon<T>(db: PGlite, fn: () => Promise<T>): Promise<T> {
  return asRole(db, "anon", { role: "anon" }, fn);
}

export function asService<T>(db: PGlite, fn: () => Promise<T>): Promise<T> {
  return asRole(db, "service_role", { role: "service_role" }, fn);
}
