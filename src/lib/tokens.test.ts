import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { generateToken, hashToken } from "./tokens";

describe("tokens", () => {
  it("token has at least 43 base64url characters and does not repeat", () => {
    const tokens = Array.from({ length: 100 }, generateToken);
    for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    expect(new Set(tokens).size).toBe(100);
  });

  it("hashToken is SHA-256 hex and differs between tokens", () => {
    const [a, b] = [generateToken(), generateToken()];
    expect(hashToken(a)).toBe(createHash("sha256").update(a).digest("hex"));
    expect(hashToken(a)).not.toBe(hashToken(b));
  });
});
