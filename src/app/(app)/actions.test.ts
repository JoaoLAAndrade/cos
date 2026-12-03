import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppRole } from "@/lib/auth/members";
import * as catalog from "./catalog/actions";
import * as contacts from "./contacts/actions";
import * as jobs from "./jobs/actions";
import * as budget from "./jobs/[jobId]/budget/actions";
import * as changeOrders from "./jobs/[jobId]/change-orders/actions";
import * as estimate from "./jobs/[jobId]/estimate/actions";
import * as expenses from "./jobs/[jobId]/expenses/actions";
import * as invoices from "./jobs/[jobId]/invoices/actions";
import * as logs from "./jobs/[jobId]/logs/actions";
import * as proposal from "./jobs/[jobId]/proposal/actions";
import * as schedule from "./jobs/[jobId]/schedule/actions";
import * as settings from "./settings/actions";
import * as members from "./settings/members/actions";

const { session, reached } = vi.hoisted(() => ({
  session: { role: "field" as string },
  reached: () => {
    throw new Error("reached the database");
  },
}));

vi.mock("@/lib/auth/active-org", async () => {
  const { assertCapability } = await import("@/lib/auth/permissions");
  const membership = () => ({ orgId: "org", userId: "user", role: session.role as AppRole });
  return {
    assertCapability,
    getActiveOrgId: async () => membership().orgId,
    getMembership: async () => membership(),
  };
});
// A refused call must stop before it touches the database or a file.
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: reached }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabase: reached }));
vi.mock("@/lib/files/server", () => ({ discardReceipt: reached, removeJobFile: reached }));
vi.mock("@/lib/change-orders/server", () => ({ snapshotOf: reached }));

const id = "00000000-0000-4000-8000-000000000000";
const form = new FormData();
type Call = () => Promise<{ ok: boolean; error?: string }>;
const any = (fn: unknown, ...args: unknown[]): Call => () => (fn as (...a: unknown[]) => ReturnType<Call>)(...args);

/** For each role, every action it must not run. */
const REFUSED: Record<string, [AppRole, Call][]> = {
  createContact: [["field", any(contacts.createContact, {})]],
  updateContact: [["field", any(contacts.updateContact, id, {})]],
  createCatalogItem: [["accounting", any(catalog.createCatalogItem, {})], ["pm", any(catalog.createCatalogItem, {})]],
  updateCatalogItem: [["accounting", any(catalog.updateCatalogItem, id, {})]],
  setCatalogItemActive: [["accounting", any(catalog.setCatalogItemActive, id, false)]],
  createJob: [["pm", any(jobs.createJob, {})]],
  updateJobStatus: [["field", any(jobs.updateJobStatus, id, "sold")]],
  saveBudgetNote: [["pm", any(budget.saveBudgetNote, id, null, form)]],
  createEstimate: [["accounting", any(estimate.createEstimate, id)]],
  upsertArea: [["pm", any(estimate.upsertArea, id, null, { name: "Room", lengthFt: null, widthFt: null, sqft: 10, wasteBp: 0 })]],
  deleteArea: [["pm", any(estimate.deleteArea, id)]],
  addLineFromCatalog: [["accounting", any(estimate.addLineFromCatalog, null, id, id)]],
  upsertLine: [["pm", any(estimate.upsertLine, id, { areaId: null }, { description: "x", costType: "labor", unit: "each", qtyMode: "manual", manualQty: 1, unitCostCents: 1, markupBp: 0, taxable: false })]],
  deleteLine: [["pm", any(estimate.deleteLine, id)]],
  newEstimateVersion: [["accounting", any(estimate.newEstimateVersion, id)]],
  generateProposal: [["accounting", any(proposal.generateProposal, id)]],
  revokeProposal: [["pm", any(proposal.revokeProposal, id)]],
  createChangeOrder: [["accounting", any(changeOrders.createChangeOrder, id, null, form)]],
  saveChangeOrder: [["pm", any(changeOrders.saveChangeOrder, id, null, form)]],
  addCoLineFromCatalog: [["accounting", any(changeOrders.addCoLineFromCatalog, id, id)]],
  upsertCoLine: [["pm", any(changeOrders.upsertCoLine, id, null, { description: "x", costType: "labor", unit: "each", qtyMode: "manual", manualQty: 1, unitCostCents: 1, markupBp: 0, taxable: false })]],
  deleteCoLine: [["pm", any(changeOrders.deleteCoLine, id, id)]],
  sendChangeOrder: [["accounting", any(changeOrders.sendChangeOrder, id)]],
  revokeChangeOrder: [["accounting", any(changeOrders.revokeChangeOrder, id)]],
  createFinalInvoice: [["pm", any(invoices.createFinalInvoice, id)]],
  updateDraftInvoice: [["pm", any(invoices.updateDraftInvoice, id, { issueDate: "2026-12-03", dueDate: "" })]],
  sendInvoice: [["pm", any(invoices.sendInvoice, id)]],
  voidInvoice: [["accounting", any(invoices.voidInvoice, id)]],
  recordPayment: [["pm", any(invoices.recordPayment, id, { amountCents: 1, method: "cash", paidOn: "2026-12-03", reference: "" })]],
  deletePayment: [["pm", any(invoices.deletePayment, id)]],
  createExpense: [["field", any(expenses.createExpense, id, {}, null)]],
  deleteExpense: [["pm", any(expenses.deleteExpense, id)]],
  createDailyLog: [["accounting", any(logs.createDailyLog, id, {})]],
  updateDailyLog: [["accounting", any(logs.updateDailyLog, id, {})]],
  deleteDailyLog: [["accounting", any(logs.deleteDailyLog, id)]],
  upsertTask: [["field", any(schedule.upsertTask, id, null, {})], ["accounting", any(schedule.upsertTask, id, id, {})]],
  setTaskStatus: [["accounting", any(schedule.setTaskStatus, id, "done")]],
  deleteTask: [["field", any(schedule.deleteTask, id)]],
  updateOrganization: [["accounting", any(settings.updateOrganization, {})]],
  uploadLogo: [["pm", any(settings.uploadLogo, null, form)]],
  addMember: [["pm", any(members.addMember, {})]],
  resetMemberPassword: [["accounting", any(members.resetMemberPassword, id)]],
  changeMemberRole: [["field", any(members.changeMemberRole, id, "admin")]],
};

describe("actions refuse roles outside the matrix", () => {
  beforeEach(() => {
    session.role = "field";
  });

  it.each(Object.entries(REFUSED))("%s", async (_, cases) => {
    for (const [role, call] of cases) {
      session.role = role;
      expect(await call()).toEqual({ ok: false, error: "forbidden" });
    }
  });
});
