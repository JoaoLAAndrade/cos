import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppRole } from "@/lib/auth/members";
import { deleteBillPayment } from "./actions";

const state = vi.hoisted(() => ({
  role: "owner" as string,
  found: { id: "x" } as { id: string } | null,
  error: null as { message: string } | null,
  calls: [] as unknown[][],
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth/active-org", async () => {
  const { assertCapability } = await import("@/lib/auth/permissions");
  return { assertCapability, getMembership: async () => ({ orgId: "org", userId: "user", role: state.role as AppRole }) };
});
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => {
    const query = {
      select: () => query,
      eq: (...args: unknown[]) => (state.calls.push(["eq", ...args]), query),
      maybeSingle: async () => ({ data: state.found, error: null }),
    };
    return { from: () => query, rpc: async (...args: unknown[]) => (state.calls.push(["rpc", ...args]), { error: state.error }) };
  },
}));
vi.mock("@/lib/files/server", () => ({ discardReceipt: vi.fn() }));
vi.mock("@/lib/lien-waivers/server", () => ({ requestIncomingWaiver: vi.fn() }));
vi.mock("@/app/(app)/contacts/[id]/compliance/data", () => ({ listComplianceDocs: vi.fn() }));

const id = "00000000-0000-4000-8000-000000000000";

describe("deleteBillPayment", () => {
  beforeEach(() => {
    Object.assign(state, { role: "owner", found: { id }, error: null, calls: [] });
  });

  it.each(["pm", "field", "accounting"])("refuses %s", async (role) => {
    state.role = role;
    expect(await deleteBillPayment(id)).toEqual({ ok: false, error: "forbidden" });
    expect(state.calls).toEqual([]);
  });

  it.each(["owner", "admin"])("lets %s delete a payment of the active company", async (role) => {
    state.role = role;
    expect(await deleteBillPayment(id)).toEqual({ ok: true });
    expect(state.calls).toContainEqual(["eq", "organization_id", "org"]);
    expect(state.calls).toContainEqual(["rpc", "delete_bill_payment", { p_id: id }]);
  });

  it("does not touch a payment of another company", async () => {
    state.found = null;
    expect(await deleteBillPayment(id)).toEqual({ ok: false, error: "notFound" });
    expect(state.calls.filter(([name]) => name === "rpc")).toEqual([]);
  });

  it("explains a signed waiver", async () => {
    state.error = { message: "waiver_signed" };
    expect(await deleteBillPayment(id)).toEqual({ ok: false, error: "waiverSigned" });
  });

  it("refuses a bad id", async () => {
    expect(await deleteBillPayment("x")).toEqual({ ok: false, error: "invalidInput" });
  });
});
