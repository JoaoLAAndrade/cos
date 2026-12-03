import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppLocale } from "@/lib/locale";
import { setLocale } from "./locale-cookie";

// next/headers only works inside a real request, so the cookie jar is faked.
const set = vi.fn();
vi.mock("next/headers", () => ({ cookies: async () => ({ set }) }));

// The database is a network service: only the calls made to it are recorded.
let userId: string | null = null;
const update = vi.fn();
const eq = vi.fn(async () => ({ error: null }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
    from: () => ({ update: (values: unknown) => (update(values), { eq }) }),
  }),
}));

describe("setLocale", () => {
  beforeEach(() => {
    userId = null;
    vi.clearAllMocks();
  });

  it("stores the language in the cos_locale cookie", async () => {
    await setLocale("pt-BR");
    expect(set).toHaveBeenCalledWith("cos_locale", "pt-BR", expect.objectContaining({ path: "/" }));
    expect(update).not.toHaveBeenCalled();
  });

  it("also saves it in the profile of a signed-in user, so the next login keeps it", async () => {
    userId = "user-1";
    await setLocale("pt-BR");
    expect(update).toHaveBeenCalledWith({ locale: "pt-BR" });
    expect(eq).toHaveBeenCalledWith("id", "user-1");
  });

  it("ignores unsupported values sent by the browser", async () => {
    userId = "user-1";
    await setLocale("fr" as AppLocale);
    expect(set).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});
