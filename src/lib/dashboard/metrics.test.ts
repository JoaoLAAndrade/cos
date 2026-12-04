import { describe, expect, it } from "vitest";
import { APP_ROLES } from "../auth/members";
import { todayIn } from "../proposals/rules";
import {
  billsDueSoon, collectedByMonth, collectedLast30, complianceItems, dashboardBlocks, dayPart, homeShortcuts, isActiveJob, jobReports, payables, receivables,
  soldInPeriod, spentProgress, todayAndWeek,
} from "./metrics";

const invoice = (status: string, totalCents: number, paidCents: number, dueOn: string | null) => ({ status, totalCents, paidCents, dueOn });
const bill = (status: "submitted" | "approved" | "rejected" | "partially_paid" | "paid" | "void", amountCents: number, paidCents: number, dueOn: string | null) => ({
  status, amountCents, paidCents, dueOn,
});

describe("receivables", () => {
  it("counts the balance of sent invoices only", () => {
    const invoices = [
      invoice("sent", 1000, 0, "2026-12-31"),
      invoice("partially_paid", 1000, 400, "2026-12-31"),
      invoice("paid", 1000, 1000, "2026-01-01"),
      invoice("draft", 5000, 0, "2026-01-01"),
      invoice("void", 7000, 0, "2026-01-01"),
    ];
    expect(receivables(invoices, "2026-12-03")).toEqual({ openCents: 1600, overdueCents: 0 });
  });

  it("overdue uses due date in NY", () => {
    // 10 pm on 12/03 in New York is already 12/04 in UTC.
    const today = todayIn("America/New_York", new Date("2026-12-04T03:00:00Z"));
    const invoices = [invoice("sent", 100, 0, "2026-12-03"), invoice("sent", 200, 50, "2026-12-02"), invoice("sent", 400, 0, null)];
    expect(receivables(invoices, today)).toEqual({ openCents: 650, overdueCents: 150 });
  });
});

describe("payables", () => {
  it("payables ignore submitted bills", () => {
    const bills = [
      bill("submitted", 9000, 0, "2026-12-04"),
      bill("rejected", 9000, 0, "2026-12-04"),
      bill("void", 9000, 0, "2026-12-04"),
      bill("paid", 500, 500, "2026-12-04"),
      bill("approved", 1000, 0, "2026-12-10"),
      bill("partially_paid", 1000, 300, "2026-12-11"),
    ];
    expect(payables(bills, "2026-12-03")).toEqual({ approvedUnpaidCents: 1700, dueIn7DaysCents: 1000 });
  });

  it("due in 7 days runs from today to today plus 7; late and undated bills stay only in the total", () => {
    const bills = [
      bill("approved", 1, 0, "2026-12-02"),
      bill("approved", 2, 0, "2026-12-03"),
      bill("approved", 4, 0, "2026-12-10"),
      bill("approved", 8, 0, null),
    ];
    expect(payables(bills, "2026-12-03")).toEqual({ approvedUnpaidCents: 15, dueIn7DaysCents: 6 });
  });
});

describe("soldInPeriod", () => {
  it("dates a budget by the New York calendar, both ends included", () => {
    const budgets = [
      { createdAt: "2026-12-01T04:59:00Z", contractTotalCents: 1 }, // 11/30 in New York
      { createdAt: "2026-12-01T05:00:00Z", contractTotalCents: 2 },
      { createdAt: "2027-01-01T04:00:00Z", contractTotalCents: 4 }, // 12/31
      { createdAt: "2027-01-01T05:00:00Z", contractTotalCents: 8 },
    ];
    expect(soldInPeriod(budgets, "2026-12-01", "2026-12-31")).toBe(6);
    expect(soldInPeriod(budgets, "2026-01-01", "2026-12-31")).toBe(7);
  });
});

describe("collectedLast30", () => {
  it("counts today and the 29 days before it", () => {
    const payments = [
      { paidOn: "2026-11-03", amountCents: 1 },
      { paidOn: "2026-11-04", amountCents: 2 },
      { paidOn: "2026-12-03", amountCents: 4 },
      { paidOn: "2026-12-04", amountCents: 8 },
    ];
    expect(collectedLast30(payments, "2026-12-03")).toBe(6);
  });
});

describe("jobReports", () => {
  it("only sold and in-progress jobs are active", () => {
    expect(["lead", "estimating", "sold", "in_progress", "complete", "warranty", "lost"].filter(isActiveJob)).toEqual(["sold", "in_progress"]);
  });

  it("gives each job its own planned and real profit", () => {
    const [kitchen, bath] = jobReports({
      jobs: [{ id: "k", name: "Kitchen" }, { id: "b", name: "Bath" }],
      budgetLines: [{ jobId: "k", costCodeId: null, costType: "material", costCents: 600, priceCents: 1000 }],
      expenses: [
        { jobId: "k", costCodeId: null, costType: "material", amountCents: 200 },
        { jobId: "other", costCodeId: null, costType: "material", amountCents: 999 },
      ],
      bills: [
        { jobId: "k", costCodeId: null, costType: "subcontractor", status: "approved", amountCents: 100, paidCents: 0 },
        { jobId: "k", costCodeId: null, costType: "subcontractor", status: "submitted", amountCents: 5000, paidCents: 0 },
      ],
      contracts: [{ jobId: "k", originalCents: 1000, changeOrdersCents: 200 }],
      invoices: [{ jobId: "k", status: "partially_paid", total_cents: 800, paid_cents: 500 }],
    });
    expect([kitchen.name, kitchen.report.budgetCostCents, kitchen.report.actualCostCents]).toEqual(["Kitchen", 600, 300]);
    expect([kitchen.report.projectedProfitCents, kitchen.report.currentProfitCents]).toEqual([600, 200]);
    expect([bath.report.actualCostCents, bath.report.projectedProfitCents]).toEqual([0, 0]);
  });
});

describe("complianceItems", () => {
  const names = (items: ReturnType<typeof complianceItems>) => Object.fromEntries(Object.entries(items).map(([kind, list]) => [kind, list.map((c) => c.name)]));
  const contacts = [
    { id: "s", type: "sub", name: "Sub" },
    { id: "v", type: "vendor", name: "Vendor" },
  ];
  const docs = [
    { contact_id: "s", kind: "coi", status: "accepted", coverage: "general_liability", expires_on: "2026-12-01" },
    { contact_id: "v", kind: "coi", status: "accepted", coverage: "auto", expires_on: "2026-12-20" },
    { contact_id: "v", kind: "coi", status: "pending_review", coverage: "auto", expires_on: "2027-12-20" },
  ] as const;

  it("finance sees expired, expiring, missing W-9 and documents waiting; workers comp is only a warning", () => {
    expect(names(complianceItems("accounting", contacts, [...docs], "2026-12-03"))).toEqual({
      coi_expired: ["Sub"],
      coi_expiring: ["Vendor"],
      w9_missing: ["Sub"],
      pending_review: ["Vendor"],
    });
  });

  it("the project manager sees only expired insurance of subs", () => {
    const vendorExpired = [...docs, { contact_id: "v", kind: "coi", status: "accepted", coverage: "umbrella", expires_on: "2026-01-01" } as const];
    expect(complianceItems("pm", contacts, vendorExpired, "2026-12-03")).toEqual({ coi_expired: [{ id: "s", name: "Sub" }] });
    expect(complianceItems("field", contacts, vendorExpired, "2026-12-03")).toEqual({});
  });
});

describe("todayAndWeek", () => {
  it("puts late and already started tasks in today, the rest of the 7 days in the week", () => {
    const task = (title: string, startOn: string | null, dueOn: string | null, status: "todo" | "done" = "todo") => ({ title, startOn, dueOn, status });
    const { today, week } = todayAndWeek(
      [
        task("late", null, "2026-12-01"),
        task("running", "2026-12-01", "2026-12-05"),
        task("due today", null, "2026-12-03"),
        task("friday", "2026-12-04", "2026-12-04"),
        task("far", "2026-12-20", null),
        task("old done", null, "2026-12-01", "done"),
      ],
      "2026-12-03",
    );
    expect(today.map((t) => t.title)).toEqual(["late", "running", "due today"]);
    expect(week.map((t) => t.title)).toEqual(["friday"]);
  });
});

describe("dashboardBlocks", () => {
  it("follows the role matrix", () => {
    expect(Object.fromEntries(APP_ROLES.map((role) => [role, dashboardBlocks(role)]))).toEqual({
      owner: ["alerts", "money", "profit"],
      admin: ["alerts", "money", "profit"],
      pm: ["alerts", "cost"],
      field: ["field"],
      accounting: ["alerts", "money"],
    });
  });
});

describe("collectedByMonth", () => {
  it("gives the last six months, oldest first, across the year turn", () => {
    const payments = [
      { paidOn: "2026-02-10", amountCents: 100 },
      { paidOn: "2026-02-28", amountCents: 50 },
      { paidOn: "2025-12-31", amountCents: 7 },
      { paidOn: "2025-09-30", amountCents: 999 },
      { paidOn: "2026-03-05", amountCents: 999 },
    ];
    expect(collectedByMonth(payments, "2026-02-28")).toEqual([
      { month: "2025-09", cents: 999 },
      { month: "2025-10", cents: 0 },
      { month: "2025-11", cents: 0 },
      { month: "2025-12", cents: 7 },
      { month: "2026-01", cents: 0 },
      { month: "2026-02", cents: 150 },
    ]);
  });

  it("leaves out money dated after today", () => {
    expect(collectedByMonth([{ paidOn: "2026-12-04", amountCents: 5 }], "2026-12-03").at(-1)).toEqual({ month: "2026-12", cents: 0 });
  });
});

describe("billsDueSoon", () => {
  it("lists approved bills with a balance that are late or due within 7 days", () => {
    const bills = [
      { id: "late", ...bill("approved", 100, 0, "2026-11-01") },
      { id: "soon", ...bill("partially_paid", 100, 40, "2026-12-10") },
      { id: "far", ...bill("approved", 100, 0, "2026-12-11") },
      { id: "waiting", ...bill("submitted", 100, 0, "2026-12-03") },
      { id: "paid", ...bill("paid", 100, 100, "2026-12-03") },
    ];
    expect(billsDueSoon(bills, "2026-12-03").map((b) => [b.id, b.balanceCents, b.late])).toEqual([["late", 100, true], ["soon", 60, false]]);
  });
});

describe("dayPart", () => {
  it("follows the clock of the company, not UTC", () => {
    const at = (iso: string) => dayPart(new Date(iso), "America/New_York");
    expect(at("2026-12-03T13:00:00Z")).toBe("morning");
    expect(at("2026-12-03T17:00:00Z")).toBe("afternoon");
    expect(at("2026-12-03T23:00:00Z")).toBe("evening");
    expect(at("2026-12-03T05:00:00Z")).toBe("morning");
  });
});

describe("spentProgress", () => {
  it("caps the bar at 100 and says when the plan was passed", () => {
    expect(spentProgress(600, 150)).toEqual({ percent: 25, over: false });
    expect(spentProgress(100, 250)).toEqual({ percent: 100, over: true });
    expect(spentProgress(0, 0)).toEqual({ percent: 0, over: false });
    expect(spentProgress(0, 10)).toEqual({ percent: 100, over: true });
  });
});

describe("homeShortcuts", () => {
  it("offers each role only what it may do", () => {
    const all = ["newJob", "newEstimate", "clock", "payment", "expense", "photo"];
    expect(Object.fromEntries(APP_ROLES.map((role) => [role, homeShortcuts(role).map((s) => s.id)]))).toMatchObject({
      owner: all,
      admin: all,
      pm: ["clock", "expense", "photo"],
      accounting: ["clock", "payment", "expense"],
      field: ["clock", "photo"],
    });
  });
});
