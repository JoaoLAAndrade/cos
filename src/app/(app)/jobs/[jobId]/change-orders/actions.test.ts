import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppRole } from "@/lib/auth/members";
import { deleteChangeOrder } from "./actions";

const state = vi.hoisted(() => ({
  role: "owner" as string,
  deleted: [] as { job_id: string }[],
  filters: [] as unknown[][],
}));
const redirect = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/auth/active-org", async () => {
  const { assertCapability } = await import("@/lib/auth/permissions");
  return { assertCapability, getMembership: async () => ({ orgId: "org", userId: "user", role: state.role as AppRole }) };
});
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => {
    const query = {
      delete: () => query,
      eq: (...args: unknown[]) => (state.filters.push(args), query),
      select: async () => ({ data: state.deleted, error: null }),
    };
    return { from: () => query };
  },
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabase: () => {
    throw new Error("a delete runs as the user");
  },
}));
vi.mock("@/lib/change-orders/server", () => ({ snapshotOf: vi.fn() }));

const id = "00000000-0000-4000-8000-000000000000";

describe("deleteChangeOrder", () => {
  beforeEach(() => {
    Object.assign(state, { role: "owner", deleted: [{ job_id: "job" }], filters: [] });
    redirect.mockClear();
  });

  it.each(["pm", "field", "accounting"])("refuses %s", async (role) => {
    state.role = role;
    expect(await deleteChangeOrder(id)).toEqual({ ok: false, error: "forbidden" });
    expect(state.filters).toEqual([]);
  });

  it("deletes only a draft of the active company, then goes back to the list", async () => {
    await deleteChangeOrder(id);
    expect(state.filters).toEqual([["organization_id", "org"], ["id", id], ["status", "draft"]]);
    expect(redirect).toHaveBeenCalledWith("/jobs/job/change-orders");
  });

  it("says a change order that is no longer a draft is locked", async () => {
    state.deleted = [];
    expect(await deleteChangeOrder(id)).toEqual({ ok: false, error: "coLocked" });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("refuses a bad id", async () => {
    expect(await deleteChangeOrder("x")).toEqual({ ok: false, error: "invalidInput" });
  });
});
