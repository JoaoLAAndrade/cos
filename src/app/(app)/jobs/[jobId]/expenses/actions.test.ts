import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppRole } from "@/lib/auth/members";
import { updateExpense } from "./actions";

const state = vi.hoisted(() => ({
  role: "pm" as string,
  found: null as { job_id: string; receipt_file_id: string | null } | null,
  saved: [] as { id: string }[],
  error: null as { message: string } | null,
  updates: [] as Record<string, unknown>[],
  filters: [] as unknown[][],
}));
const files = vi.hoisted(() => ({ discardReceipt: vi.fn(), removeJobFile: vi.fn() }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth/active-org", async () => {
  const { assertCapability } = await import("@/lib/auth/permissions");
  return { assertCapability, getMembership: async () => ({ orgId: "org", userId: "user", role: state.role as AppRole }) };
});
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    from: () => {
      let writing = false;
      const query = {
        select: () => (writing ? Promise.resolve({ data: state.saved, error: state.error }) : query),
        update: (values: Record<string, unknown>) => ((writing = true), state.updates.push(values), query),
        eq: (...args: unknown[]) => (state.filters.push(args), query),
        maybeSingle: async () => ({ data: state.found, error: null }),
      };
      return query;
    },
  }),
}));
vi.mock("@/lib/files/server", () => files);

const id = "00000000-0000-4000-8000-000000000000";
const receipt = "00000000-0000-4000-8000-000000000001";
const old = "00000000-0000-4000-8000-000000000002";
const input = { spentOn: "2026-12-04", vendorId: null, costType: "material" as const, costCodeId: null, description: "Grout", amountCents: 1234 };

describe("updateExpense", () => {
  beforeEach(() => {
    Object.assign(state, { role: "pm", found: { job_id: "job", receipt_file_id: old }, saved: [{ id }], error: null, updates: [], filters: [] });
    vi.clearAllMocks();
  });

  it("refuses the field", async () => {
    state.role = "field";
    expect(await updateExpense(id, input, null)).toEqual({ ok: false, error: "forbidden" });
    expect(state.updates).toEqual([]);
  });

  it.each(["owner", "admin", "pm", "accounting"])("lets %s change it, inside the active company, keeping the receipt", async (role) => {
    state.role = role;
    expect(await updateExpense(id, input, null)).toEqual({ ok: true });
    expect(state.updates).toEqual([
      { spent_on: "2026-12-04", vendor_id: null, cost_type: "material", cost_code_id: null, description: "Grout", amount_cents: 1234 },
    ]);
    expect(state.filters).toContainEqual(["organization_id", "org"]);
    expect(files.removeJobFile).not.toHaveBeenCalled();
  });

  it("replaces the receipt and removes the old one", async () => {
    expect(await updateExpense(id, input, receipt)).toEqual({ ok: true });
    expect(state.updates[0]).toMatchObject({ receipt_file_id: receipt });
    expect(files.removeJobFile).toHaveBeenCalledWith(expect.anything(), "org", old);
  });

  it("throws away the new receipt when the values are refused", async () => {
    expect(await updateExpense(id, { ...input, amountCents: 0 }, receipt)).toEqual({ ok: false, error: "invalidInput" });
    expect(files.discardReceipt).toHaveBeenCalledWith(expect.anything(), "org", "job", receipt);
    expect(state.updates).toEqual([]);
  });

  it("throws away the new receipt when the database refuses", async () => {
    state.error = { message: "no" };
    expect(await updateExpense(id, input, receipt)).toEqual({ ok: false, error: "generic" });
    expect(files.discardReceipt).toHaveBeenCalledWith(expect.anything(), "org", "job", receipt);
    expect(files.removeJobFile).not.toHaveBeenCalled();
  });

  it("does not find an expense of another company", async () => {
    state.found = null;
    expect(await updateExpense(id, input, null)).toEqual({ ok: false, error: "notFound" });
    expect(state.updates).toEqual([]);
  });
});
