import { describe, expect, it, vi } from "vitest";
import { requireCapability } from "./active-org";

const session = vi.hoisted(() => ({ role: "field" }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: () => {
    throw new Error("REDIRECT");
  },
}));
vi.mock("./session", () => ({ requireUser: async () => ({ userId: "u1" }) }));
vi.mock("@/lib/supabase/server", () => ({
  // memberships: the list of orgs is awaited after order(); the role comes from single().
  createServerSupabase: async () => {
    const query = {
      select: () => query,
      eq: () => query,
      order: () => query,
      single: async () => ({ data: { role: session.role }, error: null }),
      then: (done: (v: unknown) => void) => done({ data: [{ organization_id: "o1" }], error: null }),
    };
    return { from: () => query };
  },
}));

describe("requireCapability", () => {
  it("returns the membership when the role has the capability", async () => {
    session.role = "accounting";
    await expect(requireCapability("bills.pay")).resolves.toEqual({ orgId: "o1", userId: "u1", role: "accounting" });
  });

  it("answers 404 when it does not", async () => {
    session.role = "field";
    await expect(requireCapability("bills.pay")).rejects.toThrow("NOT_FOUND");
  });
});
