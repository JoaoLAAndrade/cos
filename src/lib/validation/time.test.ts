import { describe, expect, it } from "vitest";
import { editEntrySchema, readLocation } from "./time";

describe("readLocation", () => {
  it("keeps a good reading, rounded for the database", () => {
    expect(readLocation({ status: "ok", lat: 33.7490001234, lng: -84.3879824, accuracy: 12.6 })).toEqual({
      status: "ok", lat: 33.749, lng: -84.387982, accuracy: 13,
    });
  });

  it("never refuses: anything unusable becomes a record without a location", () => {
    expect(readLocation({ status: "denied", lat: null, lng: null, accuracy: null })).toEqual({ status: "denied", lat: null, lng: null, accuracy: null });
    for (const bad of [null, {}, { status: "ok", lat: 200, lng: 0, accuracy: 1 }, { status: "ok", lat: null, lng: null, accuracy: null }]) {
      expect(readLocation(bad)).toEqual({ status: "unavailable", lat: null, lng: null, accuracy: null });
    }
  });
});

describe("editEntrySchema", () => {
  const good = { clockIn: "2026-12-03T08:00", clockOut: "2026-12-03T16:00", reason: "forgot" };

  it("accepts a correction, with the clock out blank for an open entry", () => {
    expect(editEntrySchema.parse(good)).toEqual(good);
    expect(editEntrySchema.parse({ ...good, clockOut: "" }).clockOut).toBeNull();
  });

  it("asks for a reason of at least 3 letters and a clock out after the clock in", () => {
    expect(editEntrySchema.safeParse({ ...good, reason: "  a " }).error!.issues[0].path).toEqual(["reason"]);
    expect(editEntrySchema.safeParse({ ...good, clockOut: good.clockIn }).error!.issues[0].path).toEqual(["clockOut"]);
  });
});
