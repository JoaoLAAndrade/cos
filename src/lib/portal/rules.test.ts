import { describe, expect, it } from "vitest";
import { billOptions, canHavePortal, linkState, sniffFile } from "./rules";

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

describe("portal uploads", () => {
  it("knows PDF, JPG and PNG by their first bytes", () => {
    expect(sniffFile(new TextEncoder().encode("%PDF-1.7"))).toEqual({ mime: "application/pdf", extension: "pdf" });
    expect(sniffFile(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toEqual({ mime: "image/jpeg", extension: "jpg" });
    expect(sniffFile(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toEqual({ mime: "image/png", extension: "png" });
    for (const other of ["<html>", "GIF89a", "%PD", ""]) expect(sniffFile(new TextEncoder().encode(other))).toBeNull();
  });

  it("a bill goes against each order, or loose on each of their jobs once", () => {
    const texts = { orderOption: "{number} — {job}", jobOption: "No order — {job}" };
    const orders = [
      { id: "o1", jobId: "j1", number: "PO-1", jobName: "Floors" },
      { id: "o2", jobId: "j1", number: "PO-2", jobName: "Floors" },
    ];
    expect(billOptions(orders, texts)).toEqual([
      { value: "po:o1", label: "PO-1 — Floors" },
      { value: "po:o2", label: "PO-2 — Floors" },
      { value: "job:j1", label: "No order — Floors" },
    ]);
    expect(billOptions([], texts)).toEqual([]);
  });
});
