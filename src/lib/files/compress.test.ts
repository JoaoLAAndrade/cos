import { afterEach, describe, expect, it, vi } from "vitest";
import { compressImage, targetSize } from "./compress";

afterEach(() => vi.unstubAllGlobals());

function fakeBrowser(width: number, height: number) {
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: "" }),
    toBlob: vi.fn((done: (blob: Blob) => void, type: string) => done(new Blob(["small"], { type }))),
  };
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width, height, close: vi.fn() })));
  vi.stubGlobal("document", { createElement: () => canvas });
  return canvas;
}

describe("targetSize", () => {
  it("keeps the proportion and limits the longer side", () => {
    expect(targetSize(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(targetSize(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(targetSize(1601, 1, 1600)).toEqual({ width: 1600, height: 1 });
  });

  it("never enlarges", () => {
    expect(targetSize(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
});

describe("compressImage", () => {
  it("turns a large photo into a JPEG of at most 1600 px at 0.7", async () => {
    const canvas = fakeBrowser(4000, 3000);
    const out = await compressImage(new File(["x".repeat(100)], "IMG 1.PNG", { type: "image/png" }));
    expect([canvas.width, canvas.height]).toEqual([1600, 1200]);
    expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), "image/jpeg", 0.7);
    expect([out.name, out.type, out.size]).toEqual(["IMG 1.jpg", "image/jpeg", 5]);
  });

  it("returns a non-image untouched", async () => {
    const pdf = new File(["%PDF"], "r.pdf", { type: "application/pdf" });
    expect(await compressImage(pdf)).toBe(pdf);
  });

  it("returns an image the browser cannot read untouched", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => Promise.reject(new Error("unsupported"))));
    const heic = new File(["x"], "a.heic", { type: "image/heic" });
    expect(await compressImage(heic)).toBe(heic);
  });
});
