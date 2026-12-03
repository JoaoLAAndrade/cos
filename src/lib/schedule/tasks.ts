// Schedule rules. Dates are calendar days ("YYYY-MM-DD"), so the arithmetic is done in UTC.
import type { TaskStatus } from "../validation/task";

export type DateRange = { start: string; end: string };
export type TimelineBar = { id: string; offsetDays: number; spanDays: number };

const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10);

export function isOverdue(t: { status: TaskStatus; dueOn: string | null }, today: string): boolean {
  return t.status !== "done" && t.dueOn !== null && t.dueOn < today;
}

/** The week of a date, Monday to Sunday. */
export function weekRange(today: string): DateRange {
  const sinceMonday = (new Date(Date.parse(today)).getUTCDay() + 6) % 7;
  const start = addDays(today, -sinceMonday);
  return { start, end: addDays(start, 6) };
}

/** Bars inside the range, both ends included. A task with one date lasts that day; with none, it has no bar. */
export function timelineBars(tasks: { id: string; startOn: string | null; dueOn: string | null }[], range: DateRange): TimelineBar[] {
  return tasks.flatMap(({ id, startOn, dueOn }) => {
    const from = startOn ?? dueOn;
    const to = dueOn ?? startOn;
    if (!from || !to || to < range.start || from > range.end) return [];
    const first = from < range.start ? range.start : from;
    const last = to > range.end ? range.end : to;
    return [{ id, offsetDays: days(range.start, first), spanDays: days(first, last) + 1 }];
  });
}

type Dated = { startOn: string | null; dueOn: string | null };

/** Schedule order: first day, then last day; tasks without dates go last. */
export function byDate(a: Dated, b: Dated): number {
  const key = (t: Dated) => `${t.startOn ?? t.dueOn ?? "9999"} ${t.dueOn ?? t.startOn ?? "9999"}`;
  return key(a).localeCompare(key(b));
}

/** "My week": what is late, what falls in the 7 days from today, and open tasks nobody dated. */
export function myWeek<T extends Dated & { status: TaskStatus }>(tasks: T[], today: string): { overdue: T[]; upcoming: T[]; undated: T[] } {
  const last = addDays(today, 6);
  const week = { overdue: [] as T[], upcoming: [] as T[], undated: [] as T[] };
  for (const task of [...tasks].sort(byDate)) {
    const from = task.startOn ?? task.dueOn;
    if (isOverdue(task, today)) week.overdue.push(task);
    else if (!from) {
      if (task.status !== "done") week.undated.push(task);
    } else if (from <= last) {
      // Started with no end date: it goes on until somebody finishes it.
      if (task.dueOn ? task.dueOn >= today : task.status !== "done" || from >= today) week.upcoming.push(task);
    }
  }
  return week;
}
