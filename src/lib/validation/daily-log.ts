import { z } from "zod";

export const dailyLogSchema = z.object({
  logDate: z.iso.date(),
  body: z.string().trim().min(1).max(5000),
});

export type DailyLogInput = z.input<typeof dailyLogSchema>;

const ERROR_BY_FIELD: Record<string, string> = { logDate: "invalidDate", body: "bodyRequired" };

/** `error` is a translation key. */
export function parseDailyLog(input: DailyLogInput): { ok: true; input: z.output<typeof dailyLogSchema> } | { ok: false; error: string } {
  const parsed = dailyLogSchema.safeParse(input);
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, error: ERROR_BY_FIELD[String(parsed.error.issues[0].path[0])] ?? "invalidInput" };
}
