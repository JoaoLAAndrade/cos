import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppLocale } from "@/lib/locale";
import { setLocale } from "./locale-cookie";

// next/headers only works inside a real request, so the cookie jar is faked.
const set = vi.fn();
vi.mock("next/headers", () => ({ cookies: async () => ({ set }) }));

describe("setLocale", () => {
  beforeEach(() => set.mockClear());

  it("stores the language in the cos_locale cookie", async () => {
    await setLocale("pt-BR");
    expect(set).toHaveBeenCalledWith("cos_locale", "pt-BR", expect.objectContaining({ path: "/" }));
  });

  it("ignores unsupported values sent by the browser", async () => {
    await setLocale("fr" as AppLocale);
    expect(set).not.toHaveBeenCalled();
  });
});
