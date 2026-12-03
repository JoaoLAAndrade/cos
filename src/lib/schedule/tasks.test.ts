import { describe, expect, it } from "vitest";
import { taskSchema } from "../validation/task";
import { byDate, isOverdue, myWeek, timelineBars, weekRange } from "./tasks";

describe("isOverdue", () => {
  it("overdue only when not done and due before today", () => {
    const today = "2026-12-03";
    expect(isOverdue({ status: "todo", dueOn: "2026-12-02" }, today)).toBe(true);
    expect(isOverdue({ status: "in_progress", dueOn: "2026-12-02" }, today)).toBe(true);
    expect(isOverdue({ status: "done", dueOn: "2026-12-02" }, today)).toBe(false);
    expect(isOverdue({ status: "todo", dueOn: today }, today)).toBe(false);
    expect(isOverdue({ status: "todo", dueOn: null }, today)).toBe(false);
  });
});

describe("weekRange", () => {
  it("weekRange on a Sunday returns previous Monday", () => {
    expect(weekRange("2026-12-06")).toEqual({ start: "2026-11-30", end: "2026-12-06" });
  });

  it("runs Monday to Sunday, across a year boundary too", () => {
    expect(weekRange("2026-11-30")).toEqual({ start: "2026-11-30", end: "2026-12-06" });
    expect(weekRange("2027-01-01")).toEqual({ start: "2026-12-28", end: "2027-01-03" });
  });
});

describe("timelineBars", () => {
  const range = { start: "2026-11-30", end: "2026-12-06" };
  const task = (id: string, startOn: string | null, dueOn: string | null) => ({ id, startOn, dueOn });

  it("timelineBars clamps to range", () => {
    expect(
      timelineBars(
        [
          task("inside", "2026-12-01", "2026-12-03"),
          task("before", "2026-11-20", "2026-12-01"),
          task("after", "2026-12-05", "2026-12-20"),
          task("around", "2026-11-01", "2027-01-01"),
        ],
        range,
      ),
    ).toEqual([
      { id: "inside", offsetDays: 1, spanDays: 3 },
      { id: "before", offsetDays: 0, spanDays: 2 },
      { id: "after", offsetDays: 5, spanDays: 2 },
      { id: "around", offsetDays: 0, spanDays: 7 },
    ]);
  });

  it("draws a task with a single date as one day", () => {
    expect(timelineBars([task("due", null, "2026-12-02"), task("start", "2026-12-04", null)], range)).toEqual([
      { id: "due", offsetDays: 2, spanDays: 1 },
      { id: "start", offsetDays: 4, spanDays: 1 },
    ]);
  });

  it("leaves out tasks with no date or outside the range", () => {
    expect(
      timelineBars([task("none", null, null), task("past", "2026-11-01", "2026-11-29"), task("future", "2026-12-07", null)], range),
    ).toEqual([]);
  });
});

describe("taskSchema", () => {
  const uuid = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";
  const input = { title: " Tile ", notes: "", status: "todo", startOn: "", dueOn: "", assigneeUserId: "", assigneeContactId: "" };

  it("trims the title and turns blanks into null", () => {
    expect(taskSchema.parse(input)).toEqual({
      title: "Tile", notes: null, status: "todo", startOn: null, dueOn: null, assigneeUserId: null, assigneeContactId: null,
    });
  });

  it("refuses an empty title, a due date before the start and two assignees", () => {
    expect(taskSchema.safeParse({ ...input, title: "  " }).success).toBe(false);
    expect(taskSchema.safeParse({ ...input, startOn: "2026-12-05", dueOn: "2026-12-04" }).success).toBe(false);
    expect(taskSchema.safeParse({ ...input, assigneeUserId: uuid, assigneeContactId: uuid }).success).toBe(false);
    expect(taskSchema.safeParse({ ...input, startOn: "2026-12-04", dueOn: "2026-12-04", assigneeContactId: uuid }).success).toBe(true);
  });
});

describe("byDate", () => {
  it("orders by first day, then last day, undated last", () => {
    const list = [
      { id: "none", startOn: null, dueOn: null },
      { id: "late", startOn: "2026-12-05", dueOn: "2026-12-09" },
      { id: "short", startOn: "2026-12-05", dueOn: "2026-12-06" },
      { id: "due", startOn: null, dueOn: "2026-12-01" },
    ];
    expect(list.sort(byDate).map((t) => t.id)).toEqual(["due", "short", "late", "none"]);
  });
});

describe("myWeek", () => {
  it("splits into overdue, the next 7 days and undated", () => {
    const task = (id: string, startOn: string | null, dueOn: string | null, status: "todo" | "done" = "todo") => ({ id, startOn, dueOn, status });
    const week = myWeek(
      [
        task("overdue", null, "2026-12-02"),
        task("old-done", null, "2026-12-02", "done"),
        task("today", null, "2026-12-03"),
        task("done-today", null, "2026-12-03", "done"),
        task("seventh", "2026-12-09", "2026-12-20"),
        task("eighth", "2026-12-10", null),
        task("started", "2026-11-01", null),
        task("undated", null, null),
        task("undated-done", null, null, "done"),
      ],
      "2026-12-03",
    );
    const ids = (list: { id: string }[]) => list.map((t) => t.id);
    expect(ids(week.overdue)).toEqual(["overdue"]);
    expect(ids(week.upcoming)).toEqual(["started", "today", "done-today", "seventh"]);
    expect(ids(week.undated)).toEqual(["undated"]);
  });
});
