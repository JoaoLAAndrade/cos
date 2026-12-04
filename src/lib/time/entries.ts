// Time clock rules. Control of hours and days only: no money (spec R1).
import { instantIn, todayIn } from "../proposals/rules";
import type { DateRange } from "../schedule/tasks";

export type TimeEntry = { userId: string; jobId: string; clockInAt: string; clockOutAt: string | null };
export type TimeSummary = { userId: string; jobId: string; hours: number; days: number };
export type CsvRow = { name: string; job: string; hours: number; days: number };

const HOUR = 3_600_000;
const FORGOTTEN_AFTER = 14 * HOUR;

const span = (inAt: string, outAt: string) => Date.parse(outAt) - Date.parse(inAt);
const toHours = (ms: number) => Math.round(ms / (HOUR / 100)) / 100;

export function hoursBetween(inAt: string, outAt: string): number {
  return toHours(span(inAt, outAt));
}

/**
 * Hours and days per person and job. An entry belongs to the day it started, in
 * the company's time zone; while it is open it counts the day but no hours.
 */
export function summarize(entries: TimeEntry[], range: DateRange, tz = "America/New_York"): TimeSummary[] {
  const groups = new Map<string, { userId: string; jobId: string; ms: number; dates: Set<string> }>();
  for (const { userId, jobId, clockInAt, clockOutAt } of entries) {
    const date = todayIn(tz, new Date(clockInAt));
    if (date < range.start || date > range.end) continue;
    const key = `${userId} ${jobId}`;
    const group = groups.get(key) ?? { userId, jobId, ms: 0, dates: new Set<string>() };
    groups.set(key, group);
    group.dates.add(date);
    if (clockOutAt) group.ms += span(clockInAt, clockOutAt);
  }
  return [...groups.values()].map(({ userId, jobId, ms, dates }) => ({ userId, jobId, hours: toHours(ms), days: dates.size }));
}

/** Still open after more than 14 hours: somebody forgot to clock out. */
export function isForgotten(entry: { clockInAt: string; clockOutAt: string | null }, now: Date): boolean {
  return entry.clockOutAt === null && now.getTime() - Date.parse(entry.clockInAt) > FORGOTTEN_AFTER;
}

/** What was typed in a datetime-local field, read on the company's clock. */
export function zonedIso(local: string, tz: string): string {
  return instantIn(local, tz).toISOString();
}

/** An instant as the value of a datetime-local field, on the company's clock. */
export function toLocalInput(iso: string, tz: string): string {
  const at = new Date(iso);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).format(at);
  return `${todayIn(tz, at)}T${time}`;
}

export function mapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${lat},${lng}`;
}

// A leading quote keeps spreadsheets from running a name as a formula.
export function csvCell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(rows: CsvRow[]): string {
  const lines = rows.map((r) => [csvCell(r.name), csvCell(r.job), r.hours.toFixed(2), String(r.days)].join(","));
  return ["name,job,hours,days", ...lines].map((line) => `${line}\r\n`).join("");
}
