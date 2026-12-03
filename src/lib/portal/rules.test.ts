import { describe, expect, it } from "vitest";
import { canHavePortal, linkState } from "./rules";

describe("portal rules", () => {
  it("only subs and vendors have a portal", () => {
    expect(["sub", "vendor", "customer", "lead", "builder", "other"].filter(canHavePortal)).toEqual(["sub", "vendor"]);
  });

  it("a link is active until it expires or is revoked", () => {
    const now = new Date("2026-12-03T12:00:00Z");
    expect(linkState(null, now)).toBe("none");
    expect(linkState({ expires_at: "2026-12-04T00:00:00Z", revoked_at: null }, now)).toBe("active");
    expect(linkState({ expires_at: "2026-12-03T12:00:00Z", revoked_at: null }, now)).toBe("expired");
    expect(linkState({ expires_at: "2026-12-04T00:00:00Z", revoked_at: "2026-12-03T00:00:00Z" }, now)).toBe("revoked");
  });
});
