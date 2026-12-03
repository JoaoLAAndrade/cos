import { describe, expect, it } from "vitest";
import { pickActiveOrg } from "./pick-org";

describe("pickActiveOrg", () => {
  it("keeps the company in the cookie when the user belongs to it", () => {
    expect(pickActiveOrg("b", ["a", "b"])).toBe("b");
  });

  it("falls back to the first membership when the cookie is missing or foreign", () => {
    expect(pickActiveOrg(undefined, ["a", "b"])).toBe("a");
    expect(pickActiveOrg("other-company", ["a", "b"])).toBe("a");
  });

  it("returns null when the user has no company", () => {
    expect(pickActiveOrg("a", [])).toBeNull();
  });
});
