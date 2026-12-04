// What each dashboard block shows, read as the signed-in user: row level security applies.
import "server-only";
import type { Membership } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { isOverdue } from "@/lib/schedule/tasks";
import { all } from "@/lib/supabase/all";
import { createServerSupabase } from "@/lib/supabase/server";
import { isForgotten } from "@/lib/time/entries";
import {
  ACTIVE_JOB_STATUSES, billsDueSoon, collectedByMonth, collectedLast30, complianceItems, jobReports, payables, receivables, soldInPeriod, todayAndWeek,
} from "./metrics";

const daysBefore = (date: string, days: number) => new Date(Date.parse(date) - days * 86_400_000).toISOString().slice(0, 10);

/** `today` is the calendar day in New York. Needs dashboard.money. */
export async function loadMoney(orgId: string, today: string) {
  const supabase = await createServerSupabase();
  const [invoices, bills, payments, budgets] = await Promise.all([
    all("invoices", (from, to) =>
      supabase.from("invoices").select("status, total_cents, paid_cents, due_date")
        .eq("organization_id", orgId).in("status", ["sent", "partially_paid"]).order("id").range(from, to),
    ),
    all("bills", (from, to) =>
      supabase.from("bills").select("status, amount_cents, paid_cents, due_on")
        .eq("organization_id", orgId).in("status", ["approved", "partially_paid"]).order("id").range(from, to),
    ),
    all("payments", (from, to) =>
      supabase.from("payments").select("amount_cents, paid_on")
        .eq("organization_id", orgId).gte("paid_on", daysBefore(today, 190)).order("id").range(from, to),
    ),
    // From the first of January in UTC, which is never after New York's.
    all("budgets", (from, to) =>
      supabase.from("budgets").select("created_at, contract_total_cents")
        .eq("organization_id", orgId).gte("created_at", `${today.slice(0, 4)}-01-01`).order("id").range(from, to),
    ),
  ]);
  const received = payments.map((p) => ({ amountCents: p.amount_cents, paidOn: p.paid_on }));
  const sold = budgets.map((b) => ({ createdAt: b.created_at, contractTotalCents: b.contract_total_cents }));
  return {
    receivable: receivables(invoices.map((i) => ({ status: i.status, totalCents: i.total_cents, paidCents: i.paid_cents, dueOn: i.due_date })), today),
    payable: payables(bills.map((b) => ({ status: b.status, amountCents: b.amount_cents, paidCents: b.paid_cents, dueOn: b.due_on })), today),
    soldMonthCents: soldInPeriod(sold, `${today.slice(0, 7)}-01`, today),
    soldYearCents: soldInPeriod(sold, `${today.slice(0, 4)}-01-01`, today),
    collectedCents: collectedLast30(received, today),
    byMonth: collectedByMonth(received, today),
  };
}

async function activeJobs(orgId: string) {
  const supabase = await createServerSupabase();
  return all("jobs", (from, to) =>
    supabase.from("jobs").select("id, name").eq("organization_id", orgId).in("status", [...ACTIVE_JOB_STATUSES]).order("name").order("id").range(from, to),
  );
}

async function spending(orgId: string) {
  const supabase = await createServerSupabase();
  const [expenses, bills] = await Promise.all([
    all("expenses", (from, to) =>
      supabase.from("job_expenses").select("job_id, cost_code_id, cost_type, amount_cents").eq("organization_id", orgId).order("id").range(from, to),
    ),
    all("bills", (from, to) =>
      supabase.from("bills").select("job_id, cost_code_id, cost_type, status, amount_cents, paid_cents").eq("organization_id", orgId).order("id").range(from, to),
    ),
  ]);
  return {
    expenses: expenses.map((e) => ({ jobId: e.job_id, costCodeId: e.cost_code_id, costType: e.cost_type, amountCents: e.amount_cents })),
    bills: bills.map((b) => ({ jobId: b.job_id, costCodeId: b.cost_code_id, costType: b.cost_type, status: b.status, amountCents: b.amount_cents, paidCents: b.paid_cents })),
  };
}

/** Planned and real profit of each active job. Needs dashboard.profit. */
export async function loadProfit(orgId: string) {
  const supabase = await createServerSupabase();
  const [jobs, spent, budgets, lines, contracts, invoices] = await Promise.all([
    activeJobs(orgId),
    spending(orgId),
    all("budgets", (from, to) => supabase.from("budgets").select("id, job_id").eq("organization_id", orgId).order("id").range(from, to)),
    all("budget lines", (from, to) =>
      supabase.from("budget_lines").select("budget_id, cost_code_id, cost_type, cost_cents, price_cents").eq("organization_id", orgId).order("id").range(from, to),
    ),
    all("contract totals", (from, to) =>
      supabase.from("job_contract_totals").select("job_id, original_cents, change_orders_cents").eq("organization_id", orgId).order("job_id").range(from, to),
    ),
    all("invoices", (from, to) =>
      supabase.from("invoices").select("job_id, status, total_cents, paid_cents").eq("organization_id", orgId).order("id").range(from, to),
    ),
  ]);
  const jobOfBudget = new Map(budgets.map((b) => [b.id, b.job_id]));
  return jobReports({
    jobs,
    ...spent,
    budgetLines: lines.map((l) => ({ jobId: jobOfBudget.get(l.budget_id)!, costCodeId: l.cost_code_id, costType: l.cost_type, costCents: l.cost_cents, priceCents: l.price_cents })),
    contracts: contracts.map((c) => ({ jobId: c.job_id!, originalCents: c.original_cents!, changeOrdersCents: c.change_orders_cents! })),
    invoices: invoices.map((i) => ({ jobId: i.job_id, status: i.status, total_cents: i.total_cents, paid_cents: i.paid_cents })),
  });
}

/** Planned cost against spent, never a price: the database function returns none. Needs costing.cost. */
export async function loadJobCosts(orgId: string) {
  const supabase = await createServerSupabase();
  const [jobs, spent] = await Promise.all([activeJobs(orgId), spending(orgId)]);
  const budgets = await Promise.all(
    jobs.map(async (job) => {
      const lines = await all("budget cost", (from, to) => supabase.rpc("job_cost_budget", { p_job: job.id }).range(from, to));
      return lines.map((l) => ({ jobId: job.id, costCodeId: l.cost_code_id, costType: l.cost_type, costCents: l.cost_cents, priceCents: 0 }));
    }),
  );
  return jobReports({ jobs, ...spent, budgetLines: budgets.flat(), contracts: [], invoices: [] });
}

/** Everybody still on the clock, split between working now and forgot to clock out. */
async function openEntries(orgId: string, formerMember: string) {
  const supabase = await createServerSupabase();
  const [entries, names] = await Promise.all([
    all("time entries", (from, to) =>
      supabase.from("time_entries").select("id, user_id, clock_in_at, jobs(name)")
        .eq("organization_id", orgId).is("clock_out_at", null).order("clock_in_at").order("id").range(from, to),
    ),
    supabase.rpc("member_names", { p_org: orgId }),
  ]);
  if (names.error) throw new Error(`member names unavailable: ${names.error.message}`);
  const byId = new Map(names.data.map((row) => [row.user_id, row.full_name]));
  const now = new Date();
  const rows = entries.map((e) => ({
    id: e.id,
    name: byId.get(e.user_id) || formerMember,
    job: e.jobs?.name ?? "",
    clockInAt: e.clock_in_at,
    forgot: isForgotten({ clockInAt: e.clock_in_at, clockOutAt: null }, now),
  }));
  return { working: rows.filter((r) => !r.forgot), forgot: rows.filter((r) => r.forgot) };
}

/** The project manager's day: costs, late tasks, who is working and orders waiting. */
export async function loadCost(orgId: string, today: string, formerMember: string) {
  const supabase = await createServerSupabase();
  const [jobs, tasks, clock, orders] = await Promise.all([
    loadJobCosts(orgId),
    all("tasks", (from, to) =>
      supabase.from("tasks").select("id, job_id, title, status, due_on, jobs(name)")
        .eq("organization_id", orgId).neq("status", "done").lt("due_on", today).order("due_on").order("id").range(from, to),
    ),
    openEntries(orgId, formerMember),
    all("purchase orders", (from, to) =>
      supabase.from("purchase_orders").select("id, job_id, number, contacts(name), jobs(name)")
        .eq("organization_id", orgId).eq("status", "sent").order("issued_on").order("id").range(from, to),
    ),
  ]);
  return {
    jobs,
    lateTasks: tasks
      .filter((t) => isOverdue({ status: t.status, dueOn: t.due_on }, today))
      .map((t) => ({ id: t.id, jobId: t.job_id, title: t.title, job: t.jobs?.name ?? "", dueOn: t.due_on! })),
    onClock: clock.working,
    orders: orders.map((o) => ({ id: o.id, jobId: o.job_id, number: o.number, vendor: o.contacts?.name ?? "", job: o.jobs?.name ?? "" })),
  };
}

export type AlertKind = "coi_expired" | "coi_expiring" | "w9_missing" | "pending_review" | "bills_waiting" | "waivers_pending" | "forgot";
export type AlertEntry = { id: string; label: string; href: string; cents?: number; since?: string };
export type Alert = { kind: AlertKind; entries: AlertEntry[] };

/** Everything waiting for somebody, as far as the role may see it, each with the screen that solves it. */
export async function loadAlerts({ orgId, role }: Membership, today: string, formerMember: string): Promise<Alert[]> {
  const supabase = await createServerSupabase();
  const [contacts, docs, bills, waivers, clock] = await Promise.all([
    can(role, "coi.read")
      ? all("contacts", (from, to) => supabase.from("contacts").select("id, type, name").eq("organization_id", orgId).order("name").order("id").range(from, to))
      : [],
    can(role, "coi.read")
      ? all("compliance documents", (from, to) =>
          supabase.from("contact_compliance_documents").select("contact_id, kind, status, coverage, expires_on").eq("organization_id", orgId).order("id").range(from, to),
        )
      : [],
    can(role, "bills.approve")
      ? all("bills", (from, to) =>
          supabase.from("bills").select("id, amount_cents, contacts(name)").eq("organization_id", orgId).eq("status", "submitted").order("due_on").order("id").range(from, to),
        )
      : [],
    can(role, "waivers.incoming.manage")
      ? all("lien waivers", (from, to) =>
          supabase.from("lien_waivers").select("id, job_id, amount_cents, jobs(name)")
            .eq("organization_id", orgId).in("status", ["draft", "requested"]).order("created_at").order("id").range(from, to),
        )
      : [],
    can(role, "time.edit") ? openEntries(orgId, formerMember) : null,
  ]);

  const compliance = complianceItems(role, contacts, docs, today);
  const alerts: Alert[] = (["coi_expired", "coi_expiring", "w9_missing", "pending_review"] as const).map((kind) => ({
    kind,
    entries: (compliance[kind] ?? []).map((c) => ({ id: c.id, label: c.name, href: `/contacts/${c.id}` })),
  }));
  alerts.push(
    { kind: "bills_waiting", entries: bills.map((b) => ({ id: b.id, label: b.contacts?.name ?? "", cents: b.amount_cents, href: `/bills/${b.id}` })) },
    { kind: "waivers_pending", entries: waivers.map((w) => ({ id: w.id, label: w.jobs?.name ?? "", cents: w.amount_cents, href: `/jobs/${w.job_id}/waivers` })) },
    { kind: "forgot", entries: (clock?.forgot ?? []).map((e) => ({ id: e.id, label: `${e.name} · ${e.job}`, since: e.clockInAt, href: "/time/report" })) },
  );
  return alerts.filter((alert) => alert.entries.length > 0);
}

export async function loadFirstName(userId: string) {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("profiles").select("full_name").eq("id", userId).single();
  if (error) throw new Error(`profile unavailable: ${error.message}`);
  return data.full_name?.trim().split(/\s+/)[0] ?? "";
}

export async function hasJobs(orgId: string) {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("jobs").select("id").eq("organization_id", orgId).limit(1);
  if (error) throw new Error(`jobs unavailable: ${error.message}`);
  return data.length > 0;
}

/** The home screen's "Today": open tasks, who is working and bills coming due, as far as the role may know. */
export async function loadToday({ orgId, role }: Membership, today: string, formerMember: string) {
  const supabase = await createServerSupabase();
  const [tasks, clock, bills] = await Promise.all([
    all("tasks", (from, to) =>
      supabase.from("tasks").select("id, job_id, title, status, start_on, due_on, jobs(name)")
        .eq("organization_id", orgId).neq("status", "done").or(`start_on.lte.${today},due_on.lte.${today}`)
        .order("due_on").order("id").range(from, to),
    ),
    can(role, "time.readAll") ? openEntries(orgId, formerMember) : null,
    can(role, "bills.read")
      ? all("bills", (from, to) =>
          supabase.from("bills").select("id, status, amount_cents, paid_cents, due_on, contacts(name)")
            .eq("organization_id", orgId).in("status", ["approved", "partially_paid"]).lte("due_on", daysBefore(today, -7))
            .order("due_on").order("id").range(from, to),
        )
      : null,
  ]);
  const rows = tasks.map((t) => ({ id: t.id, jobId: t.job_id, title: t.title, job: t.jobs?.name ?? "", status: t.status, startOn: t.start_on, dueOn: t.due_on }));
  return {
    tasks: todayAndWeek(rows, today).today.map((t) => ({ ...t, late: isOverdue({ status: t.status, dueOn: t.dueOn }, today) })),
    onClock: clock?.working ?? null,
    bills:
      bills &&
      billsDueSoon(
        bills.map((b) => ({ id: b.id, vendor: b.contacts?.name ?? "", status: b.status, amountCents: b.amount_cents, paidCents: b.paid_cents, dueOn: b.due_on })),
        today,
      ),
  };
}
