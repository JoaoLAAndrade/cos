// Sample company shared by the home and dashboard tests.
import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { todayIn } from "../../src/lib/proposals/rules";
import { addToOrg, createTestUser, createTestUserWithOrg, db, type TestUser } from "./helpers";

export const today = todayIn("America/New_York", new Date());
export const plus = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

export async function row(query: PromiseLike<{ data: { id: string } | null; error: { message: string } | null }>) {
  const { data, error } = await query;
  expect(error).toBeNull();
  return data!.id;
}

export async function ok(query: PromiseLike<{ error: { message: string } | null }>) {
  expect((await query).error).toBeNull();
}

/** A sold job with money in and out, a sub with expired insurance, tasks, hours and an order waiting. */
export async function company(track: <T extends TestUser>(user: T) => T) {
  const owner = track(await createTestUserWithOrg({ orgName: "Board Co" }));
  const org = owner.orgId;
  const members = {} as Record<"pm" | "field" | "accounting", TestUser>;
  for (const [role, name] of [["pm", "Paula Manager"], ["field", "Fred Field"], ["accounting", "Ada Books"]] as const) {
    const user = track(await createTestUser());
    await addToOrg(user.id, org, role);
    await ok(db().from("profiles").update({ full_name: name }).eq("id", user.id));
    members[role] = user;
  }
  const client = db();
  const customer = await row(client.from("contacts").insert({ organization_id: org, type: "customer", name: "Ann" }).select("id").single());
  const jobId = await row(
    client.from("jobs").insert({ organization_id: org, customer_id: customer, name: "Lee kitchen", status: "in_progress", deposit_bp: 5000 }).select("id").single(),
  );
  const estimate = await row(client.from("estimates").insert({ organization_id: org, job_id: jobId, number: "EST-1" }).select("id").single());
  const budget = await row(
    client.from("budgets").insert({ organization_id: org, job_id: jobId, estimate_id: estimate, contract_total_cents: 1_000_000 }).select("id").single(),
  );
  await ok(
    client.from("budget_lines").insert({
      organization_id: org, budget_id: budget, cost_type: "material", description: "Cabinets", qty: 1, unit: "each", cost_cents: 600_000, price_cents: 1_000_000,
    }),
  );

  const invoice = await row(
    client.from("invoices")
      .insert({ organization_id: org, job_id: jobId, number: "INV-1", kind: "deposit", issue_date: plus(-20), due_date: plus(-2), subtotal_cents: 400_000, total_cents: 400_000 })
      .select("id").single(),
  );
  await ok(client.from("invoices").update({ status: "sent" }).eq("id", invoice));
  await ok(client.from("payments").insert({ organization_id: org, invoice_id: invoice, amount_cents: 200_000, method: "check", paid_on: today }));
  await ok(client.from("job_expenses").insert({ organization_id: org, job_id: jobId, spent_on: today, cost_type: "material", description: "Plywood", amount_cents: 100_000 }));

  const sub = await row(client.from("contacts").insert({ organization_id: org, type: "sub", name: "Floor Guys" }).select("id").single());
  await ok(
    client.from("contact_compliance_documents").insert({
      organization_id: org, contact_id: sub, kind: "coi", status: "accepted", received_on: plus(-400),
      storage_path: `${org}/${sub}/${randomUUID()}.pdf`, coverage: "general_liability", expires_on: plus(-5),
    }),
  );
  const bill = (amount_cents: number) =>
    row(client.from("bills").insert({ organization_id: org, job_id: jobId, contact_id: sub, cost_type: "subcontractor", bill_date: today, due_on: plus(3), amount_cents }).select("id").single());
  await ok(client.from("bills").update({ status: "approved" }).eq("id", await bill(50_000)));
  await bill(70_000);

  const order = await row(client.from("purchase_orders").insert({ organization_id: org, job_id: jobId, contact_id: sub, number: "PO-1" }).select("id").single());
  await ok(
    client.from("purchase_orders")
      .update({ status: "sent", issued_on: today, document_hash: "a".repeat(64), snapshot: { number: "PO-1", kind: "purchase_order", language: "en" } })
      .eq("id", order),
  );

  const task = (title: string, due_on: string) => ({ organization_id: org, job_id: jobId, title, due_on, assignee_user_id: members.field.id });
  await ok(client.from("tasks").insert([task("Sand the floor", plus(-1)), task("Seal the grout", today), task("Hang the doors", plus(3))]));
  const entry = (user_id: string, hours: number) => ({
    organization_id: org, job_id: jobId, user_id, clock_in_at: hoursAgo(hours), in_location_status: "unavailable" as const,
  });
  await ok(client.from("time_entries").insert([entry(members.field.id, 20), entry(members.pm.id, 1)]));
  return { owner, jobId, customer, ...members };
}

