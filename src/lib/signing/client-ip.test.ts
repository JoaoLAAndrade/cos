import { describe, expect, it } from "vitest";
import { clientIp } from "./client-ip";

const headers = (entries: Record<string, string>) => new Headers(entries);

describe("clientIp", () => {
  it("clientIp prefers x-vercel-forwarded-for", () => {
    const h = headers({ "x-vercel-forwarded-for": "203.0.113.1", "x-real-ip": "203.0.113.2", "x-forwarded-for": "203.0.113.3" });
    expect(clientIp(h)).toBe("203.0.113.1");
  });

  it("falls back to x-real-ip then first forwarded-for", () => {
    expect(clientIp(headers({ "x-real-ip": "203.0.113.2", "x-forwarded-for": "203.0.113.3" }))).toBe("203.0.113.2");
    expect(clientIp(headers({ "x-forwarded-for": "203.0.113.3, 10.0.0.1" }))).toBe("203.0.113.3");
    expect(clientIp(headers({}))).toBeNull();
  });

  it("skips an empty header", () => {
    expect(clientIp(headers({ "x-vercel-forwarded-for": " ", "x-real-ip": "203.0.113.2" }))).toBe("203.0.113.2");
  });
});
