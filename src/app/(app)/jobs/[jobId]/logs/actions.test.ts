import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppRole } from "@/lib/auth/members";
import { deletePhoto } from "./actions";

const state = vi.hoisted(() => ({
  role: "field" as string,
  deleted: [] as { storage_path: string }[],
  filters: [] as unknown[][],
  removed: [] as string[][],
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth/active-org", async () => {
  const { assertCapability } = await import("@/lib/auth/permissions");
  return { assertCapability, getMembership: async () => ({ orgId: "org", userId: "user", role: state.role as AppRole }) };
});
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => {
    const query = {
      delete: () => query,
      eq: (...args: unknown[]) => (state.filters.push(["eq", ...args]), query),
      not: (...args: unknown[]) => (state.filters.push(["not", ...args]), query),
      select: async () => ({ data: state.deleted, error: null }),
    };
    return { from: () => query, storage: { from: () => ({ remove: async (paths: string[]) => (state.removed.push(paths), { error: null }) }) } };
  },
}));

const id = "00000000-0000-4000-8000-000000000000";

describe("deletePhoto", () => {
  beforeEach(() => {
    Object.assign(state, { role: "field", deleted: [{ storage_path: "org/job/a.jpg" }], filters: [], removed: [] });
  });

  it("refuses accounting", async () => {
    state.role = "accounting";
    expect(await deletePhoto(id)).toEqual({ ok: false, error: "forbidden" });
    expect(state.filters).toEqual([]);
  });

  it.each(["owner", "admin", "pm", "field"])("lets %s try: the record, then the stored object", async (role) => {
    state.role = role;
    expect(await deletePhoto(id)).toEqual({ ok: true });
    expect(state.filters).toContainEqual(["eq", "organization_id", "org"]);
    // Only photos: a receipt is never removed this way.
    expect(state.filters).toContainEqual(["not", "daily_log_id", "is", null]);
    expect(state.removed).toEqual([["org/job/a.jpg"]]);
  });

  it("keeps the object when row level security keeps the record", async () => {
    state.deleted = [];
    expect(await deletePhoto(id)).toEqual({ ok: false, error: "forbidden" });
    expect(state.removed).toEqual([]);
  });

  it("refuses a bad id", async () => {
    expect(await deletePhoto("x")).toEqual({ ok: false, error: "invalidInput" });
  });
});
