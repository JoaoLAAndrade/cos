import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import manifest from "./manifest";

// A PNG stores width and height as big-endian integers right after the header.
function pngSize(publicPath: string) {
  const file = readFileSync(fileURLToPath(new URL(`../../public${publicPath}`, import.meta.url)));
  expect(file.subarray(1, 4).toString()).toBe("PNG");
  return `${file.readUInt32BE(16)}x${file.readUInt32BE(20)}`;
}

describe("web app manifest", () => {
  it("is installable as a standalone app", () => {
    expect(manifest()).toMatchObject({ name: "C.O.S", display: "standalone", start_url: "/" });
  });

  it("lists the 192, 512 and maskable icons", () => {
    expect(manifest().icons?.map((i) => [i.src, i.sizes, i.purpose ?? "any"])).toEqual([
      ["/icons/icon-192.png", "192x192", "any"],
      ["/icons/icon-512.png", "512x512", "any"],
      ["/icons/maskable-512.png", "512x512", "maskable"],
    ]);
  });

  it("points to PNG files of the declared size", () => {
    for (const icon of manifest().icons ?? []) expect(pngSize(icon.src)).toBe(icon.sizes);
  });
});
