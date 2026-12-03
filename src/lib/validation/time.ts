import { z } from "zod";

const reading = z.object({
  status: z.literal("ok"),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100_000_000).nullable(),
});

export type ClockLocation = {
  status: "ok" | "denied" | "unavailable";
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
};

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** A location never blocks the clock (spec R2): what cannot be used is recorded as missing. */
export function readLocation(input: unknown): ClockLocation {
  const parsed = reading.safeParse(input);
  if (parsed.success) {
    const { lat, lng, accuracy } = parsed.data;
    return { status: "ok", lat: round6(lat), lng: round6(lng), accuracy: accuracy === null ? null : Math.round(accuracy) };
  }
  const denied = (input as { status?: unknown } | null)?.status === "denied";
  return { status: denied ? "denied" : "unavailable", lat: null, lng: null, accuracy: null };
}

const wallTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).refine((v) => !Number.isNaN(Date.parse(`${v}Z`)));

export const editEntrySchema = z
  .object({
    clockIn: wallTime,
    // Blank only while the entry is still open.
    clockOut: z.union([z.literal("").transform(() => null), z.null(), wallTime]),
    reason: z.string().trim().min(3).max(500),
  })
  .refine((e) => !e.clockOut || e.clockOut > e.clockIn, { path: ["clockOut"] });

export type EditEntryInput = z.input<typeof editEntrySchema>;
