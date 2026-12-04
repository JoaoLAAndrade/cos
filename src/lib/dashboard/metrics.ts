// Dashboard numbers and who sees which block (spec §7.8). Pure: no database.
import type { AppRole } from "../auth/members";
import { can } from "../auth/permissions";
import { type ComplianceAlert, type ComplianceDoc, complianceAlerts } from "../compliance/status";
import { invoiceSums, jobCostingReport } from "../costing/report";
import type { Cents } from "../money";
import { billMatches, type BillStatus } from "../payables/rules";
import { todayIn } from "../proposals/rules";
import { myWeek } from "../schedule/tasks";
import type { TaskStatus } from "../validation/task";

const sum = <T>(rows: readonly T[], value: (row: T) => Cents) => rows.reduce((total, row) => total + value(row), 0);

/** What clients still owe on invoices that were sent. `today` and `dueOn` are days in New York. */
export function receivables(invoices: { status: string; totalCents: Cents; paidCents: Cents; dueOn: string | null }[], today: string) {
  const open = invoices.filter((i) => i.status === "sent" || i.status === "partially_paid");
  const balance = (i: (typeof open)[number]) => i.totalCents - i.paidCents;
  return { openCents: sum(open, balance), overdueCents: sum(open.filter((i) => i.dueOn !== null && i.dueOn < today), balance) };
}

/** What the company owes on approved bills. A bill waiting for approval is not owed yet. */
export function payables(bills: { status: BillStatus; amountCents: Cents; paidCents: Cents; dueOn: string | null }[], today: string) {
  const owed = bills.filter((b) => billMatches(b, "topay", today));
  const balance = (b: (typeof owed)[number]) => b.amountCents - b.paidCents;
  return {
    approvedUnpaidCents: sum(owed, balance),
    dueIn7DaysCents: sum(owed.filter((b) => billMatches(b, "due7", today)), balance),
  };
}

/** Contracts signed in the period (days in New York, both ends included). */
export function soldInPeriod(budgets: { createdAt: string; contractTotalCents: Cents }[], start: string, end: string): Cents {
  const inside = budgets.filter((b) => {
    const day = todayIn("America/New_York", new Date(b.createdAt));
    return day >= start && day <= end;
  });
  return sum(inside, (b) => b.contractTotalCents);
}

/** Money received today and in the 29 days before. */
export function collectedLast30(payments: { paidOn: string; amountCents: Cents }[], today: string): Cents {
  const first = new Date(Date.parse(today) - 29 * 86_400_000).toISOString().slice(0, 10);
  return sum(payments.filter((p) => p.paidOn >= first && p.paidOn <= today), (p) => p.amountCents);
}

export const ACTIVE_JOB_STATUSES = ["sold", "in_progress"] as const;
export const isActiveJob = (status: string) => (ACTIVE_JOB_STATUSES as readonly string[]).includes(status);

type CostingInput = Parameters<typeof jobCostingReport>[0];
type OfJob<T> = T & { jobId: string };

/** The job costing of each job, from rows of the whole company. */
export function jobReports(i: {
  jobs: { id: string; name: string }[];
  budgetLines: OfJob<CostingInput["budgetLines"][number]>[];
  expenses: OfJob<CostingInput["expenses"][number]>[];
  bills: OfJob<CostingInput["bills"][number]>[];
  contracts: OfJob<{ originalCents: Cents; changeOrdersCents: Cents }>[];
  invoices: OfJob<Parameters<typeof invoiceSums>[0][number]>[];
}) {
  return i.jobs.map(({ id, name }) => {
    const own = <T extends { jobId: string }>(rows: T[]) => rows.filter((row) => row.jobId === id);
    const contract = own(i.contracts)[0];
    const report = jobCostingReport({
      budgetLines: own(i.budgetLines),
      expenses: own(i.expenses),
      bills: own(i.bills),
      originalContractCents: contract?.originalCents ?? 0,
      changeOrdersCents: contract?.changeOrdersCents ?? 0,
      ...invoiceSums(own(i.invoices)),
    });
    return { id, name, report };
  });
}

export type ComplianceItems = Partial<Record<Exclude<ComplianceAlert["kind"], "workers_comp_missing">, { id: string; name: string }[]>>;

/**
 * The contacts behind each compliance alert, as far as the role may know: without
 * coi.manage (the project manager) only expired insurance of subs.
 */
export function complianceItems(role: AppRole, contacts: { id: string; type: string; name: string }[], docs: ComplianceDoc[], today: string): ComplianceItems {
  if (!can(role, "coi.read")) return {};
  const finance = can(role, "coi.manage");
  const items: ComplianceItems = {};
  for (const contact of contacts) {
    if (!finance && contact.type !== "sub") continue;
    for (const { kind } of complianceAlerts(contact, docs, today)) {
      // Missing workers comp is a warning on the contact, not something to chase here.
      if (kind === "workers_comp_missing" || (!finance && kind !== "coi_expired")) continue;
      (items[kind] ??= []).push({ id: contact.id, name: contact.name });
    }
  }
  return items;
}

type MyTask = { startOn: string | null; dueOn: string | null; status: TaskStatus };

/** For the field: what is for today (late included) and what comes in the rest of the week. */
export function todayAndWeek<T extends MyTask>(tasks: T[], today: string): { today: T[]; week: T[] } {
  const { overdue, upcoming } = myWeek(tasks, today);
  const started = (t: T) => (t.startOn ?? t.dueOn)! <= today;
  return { today: [...overdue, ...upcoming.filter(started)], week: upcoming.filter((t) => !started(t)) };
}

export type DashboardBlock = "alerts" | "money" | "profit" | "cost" | "field";

export function dashboardBlocks(role: AppRole): DashboardBlock[] {
  if (can(role, "dashboard.money")) return can(role, "dashboard.profit") ? ["alerts", "money", "profit"] : ["alerts", "money"];
  return can(role, "costing.cost") ? ["alerts", "cost"] : ["field"];
}

/** Money received in each of the last `months` months, up to today. Oldest first. */
export function collectedByMonth(payments: { paidOn: string; amountCents: Cents }[], today: string, months = 6) {
  const [year, month] = today.split("-").map(Number);
  return Array.from({ length: months }, (_, i) => {
    const key = new Date(Date.UTC(year, month - months + i, 1)).toISOString().slice(0, 7);
    return { month: key, cents: sum(payments.filter((p) => p.paidOn.startsWith(key) && p.paidOn <= today), (p) => p.amountCents) };
  });
}

/** Approved bills still owed that are late or due within 7 days. */
export function billsDueSoon<T extends { status: BillStatus; amountCents: Cents; paidCents: Cents; dueOn: string | null }>(bills: T[], today: string) {
  const last = new Date(Date.parse(today) + 7 * 86_400_000).toISOString().slice(0, 10);
  return bills
    .filter((b) => billMatches(b, "topay", today) && b.dueOn !== null && b.dueOn <= last)
    .map((b) => ({ ...b, balanceCents: b.amountCents - b.paidCents, late: b.dueOn! < today }));
}

export function dayPart(now: Date, timeZone: string): "morning" | "afternoon" | "evening" {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now));
  return hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
}

/** How much of the planned cost is spent, as a bar that never leaves 0–100. */
export function spentProgress(plannedCents: Cents, spentCents: Cents): { percent: number; over: boolean } {
  const over = spentCents > plannedCents;
  if (plannedCents <= 0) return { percent: over ? 100 : 0, over };
  return { percent: Math.min(100, Math.max(0, Math.round((spentCents / plannedCents) * 100))), over };
}

// `?next=` makes the job list open that screen of the chosen job.
const SHORTCUTS = [
  { id: "newJob", href: "/jobs/new", capability: "jobs.write" },
  { id: "newEstimate", href: "/jobs?next=estimate", capability: "sales.write" },
  { id: "clock", href: "/time", capability: "time.own" },
  { id: "payment", href: "/jobs?next=invoices", capability: "payments.write" },
  { id: "expense", href: "/jobs?next=expenses", capability: "expenses.write" },
  { id: "photo", href: "/jobs?next=logs", capability: "logs.write" },
] as const;

export function homeShortcuts(role: AppRole) {
  return SHORTCUTS.filter((s) => can(role, s.capability));
}
