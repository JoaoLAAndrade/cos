// One company with a user of each role and one record in every table of the role matrix.
import type { PGlite } from "@electric-sql/pglite";
import type { Capability } from "../../src/lib/auth/permissions";
import { APP_ROLES, type AppRole } from "../../src/lib/auth/members";
import { linesHash } from "../../src/lib/documents/snapshot";
import { asService, asUser, createUser } from "./harness";

export type Seed = Awaited<ReturnType<typeof seedOrgWithRoles>>;

const HASH = "a".repeat(64);

export async function seedOrgWithRoles(db: PGlite) {
  const one = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0].id;
  const users = {} as Record<AppRole, string>;
  for (const role of APP_ROLES) users[role] = await createUser(db, `${role}@example.com`);
  const orgId = await asUser(db, users.owner, () => one("select public.create_organization('Matrix') as id"));
  await asService(db, async () => {
    for (const role of APP_ROLES.filter((r) => r !== "owner")) {
      await db.query("insert into public.memberships (user_id, organization_id, role) values ($1, $2, $3)", [users[role], orgId, role]);
    }
  });

  const ids = await asService(db, async () => {
    const add = (table: string, columns: string, values: string, params: unknown[] = []) =>
      one(`insert into public.${table} (organization_id, ${columns}) values ($1, ${values}) returning id`, [orgId, ...params]);

    const contactId = await add("contacts", "name", "'Client'");
    const spareContactId = await add("contacts", "name", "'Spare'");
    const contactSubId = await add("contacts", "name, type", "'Sub', 'sub'");
    const jobId = await add("jobs", "customer_id, name, status", "$2, 'Job', 'sold'", [contactId]);
    const spareJobId = await add("jobs", "customer_id, name", "$2, 'Spare'", [contactId]);
    const costCodeId = await add("cost_codes", "code, name", "'99-000', 'Matrix'");
    const spareCostCodeId = await add("cost_codes", "code, name", "'99-001', 'Spare'");
    const catalogItemId = await add("catalog_items", "name, cost_type, unit, unit_cost_cents, markup_bp", "'Item', 'material', 'sqft', 100, 3000");

    const estimateId = await add("estimates", "job_id", "$2", [jobId]);
    const areaId = await add("estimate_areas", "estimate_id, name", "$2, 'Room'", [estimateId]);
    const estimateLineId = await add(
      "estimate_lines",
      "estimate_id, cost_type, description, unit, qty_mode, qty, unit_cost_cents, markup_bp, unit_price_cents, cost_cents, price_cents, taxable",
      "$2, 'material', 'Line', 'sqft', 'manual', 10, 100, 3000, 130, 1000, 1300, true",
      [estimateId],
    );
    // a proposal locks its estimate, so it gets one of its own (no lines: subtotal 0)
    const proposedId = await add("estimates", "job_id", "$2", [jobId]);
    const proposalId = await add(
      "proposals",
      "job_id, estimate_id, number, snapshot, document_hash, public_token_hash, expires_at",
      `$2, $3, 'PRO-1', '{"number":"PRO-1","language":"en","totals":{"subtotalCents":0},"linesHash":"${linesHash([])}"}', $4, $4, now() + interval '1 day'`,
      [jobId, proposedId, HASH],
    );
    const signatureId = await add(
      "signatures",
      "document_type, document_id, action, signer_name, consent, document_hash",
      "'proposal', $2, 'declined', 'Client', false, $3",
      [proposalId, HASH],
    );

    const budgetId = await add("budgets", "job_id, estimate_id, contract_total_cents", "$2, $3, 1300", [jobId, estimateId]);
    const budgetLineId = await add(
      "budget_lines",
      "budget_id, cost_type, cost_code_id, description, qty, unit, cost_cents, price_cents",
      "$2, 'material', $3, 'Line', 10, 'sqft', 1000, 1300",
      [budgetId, costCodeId],
    );
    const changeOrderId = await add("change_orders", "job_id, title", "$2, 'Extra'", [jobId]);
    const changeOrderLineId = await add(
      "change_order_lines",
      "change_order_id, cost_type, description, unit, taxable",
      "$2, 'labor', 'Extra', 'each', false",
      [changeOrderId],
    );

    // draft final: the one invoice that can still be deleted
    const draftInvoiceId = await add("invoices", "job_id, kind, subtotal_cents, tax_cents, total_cents", "$2, 'final', 1000, 0, 1000", [jobId]);
    const invoiceLineId = await add("invoice_lines", "invoice_id, description, unit_price_cents, amount_cents", "$2, 'Final', 1000, 1000", [draftInvoiceId]);
    const sentInvoiceId = await add("invoices", "job_id, kind, subtotal_cents, tax_cents, total_cents", "$2, 'deposit', 1000, 0, 1000", [jobId]);
    await db.query("update public.invoices set status = 'sent' where id = $1", [sentInvoiceId]);
    const paymentId = await add("payments", "invoice_id, amount_cents, method", "$2, 100, 'check'", [sentInvoiceId]);

    const logId = await add("daily_logs", "job_id, body", "$2, 'Log'", [jobId]);
    const taskId = await add("tasks", "job_id, title", "$2, 'Task'", [jobId]);
    // the field user's own entry is read by the case in time-entries.test.ts; here it is somebody else's
    const timeEntryId = await add("time_entries", "user_id, job_id, in_location_status", "$2, $3, 'denied'", [users.owner, jobId]);
    // a COI: the one kind every coi.read role sees; w9 rows are covered in compliance.test.ts
    const coiId = await add(
      "contact_compliance_documents",
      "contact_id, kind, storage_path, received_on, coverage, expires_on",
      "$2, 'coi', $3, '2026-12-03', 'general_liability', '2027-12-03'",
      [contactId, `${orgId}/${contactId}/${crypto.randomUUID()}.pdf`],
    );
    const purchaseOrderId = await add("purchase_orders", "job_id, contact_id", "$2, $3", [jobId, contactSubId]);
    const purchaseOrderLineId = await add(
      "purchase_order_lines",
      "purchase_order_id, cost_type, description, unit",
      "$2, 'labor', 'Work', 'each'",
      [purchaseOrderId],
    );
    // a vendor: payments to subs also need a W-9 and a COI (bills.test.ts)
    const contactVendorId = await add("contacts", "name, type", "'Depot', 'vendor'");
    const bill = () =>
      add("bills", "job_id, contact_id, bill_date, amount_cents", "$2, $3, '2026-12-03', 1000", [jobId, contactVendorId]);
    const billId = await bill();
    const approvedBillId = await bill();
    await db.query("update public.bills set status = 'approved' where id = $1", [approvedBillId]);
    const billPaymentId = await add("bill_payments", "bill_id, amount_cents, method, paid_on", "$2, 100, 'check', '2026-12-03'", [approvedBillId]);
    // the waivers hang on payments of their own: a waiver holds the payment the matrix deletes
    const waivedPaymentId = await add("payments", "invoice_id, amount_cents, method", "$2, 100, 'check'", [sentInvoiceId]);
    const waivedBillId = await bill();
    await db.query("update public.bills set status = 'approved' where id = $1", [waivedBillId]);
    const waivedBillPaymentId = await add("bill_payments", "bill_id, amount_cents, method, paid_on", "$2, 100, 'check', '2026-12-03'", [waivedBillId]);
    const outgoingWaiverId = await add("lien_waivers", "job_id, direction, form, amount_cents, payment_id", "$2, 'outgoing', 'final', 100, $3", [jobId, waivedPaymentId]);
    const incomingWaiverId = await add("lien_waivers", "job_id, direction, form, amount_cents, contact_id, bill_payment_id", "$2, 'incoming', 'final', 100, $3, $4", [jobId, contactVendorId, waivedBillPaymentId]);
    const portalLinkId = await add("vendor_portal_links", "contact_id, token_hash, expires_at", "$2, $3, now() + interval '30 days'", [contactSubId, HASH]);
    const file = async (name: string, dailyLogId: string | null) => {
      const path = `${orgId}/${jobId}/${name}.jpg`;
      await db.query("insert into storage.objects (bucket_id, name) values ('job-files', $1)", [path]);
      const id = await add("files", "job_id, daily_log_id, storage_path, mime_type, size_bytes", "$2, $3, $4, 'image/jpeg', 100", [jobId, dailyLogId, path]);
      return { id, path };
    };
    const photo = await file("photo", logId);
    const receipt = await file("receipt", null);
    // used by no expense, so it can still be deleted
    const spareReceipt = await file("spare-receipt", null);
    const expenseId = await add(
      "job_expenses",
      "job_id, spent_on, cost_type, description, amount_cents, receipt_file_id",
      "$2, '2026-12-02', 'material', 'Thinset', 500, $3",
      [jobId, receipt.id],
    );

    return {
      contactSubId, purchaseOrderId, purchaseOrderLineId, contactVendorId, billId, approvedBillId, billPaymentId,
      waivedPaymentId, waivedBillPaymentId, outgoingWaiverId, incomingWaiverId, portalLinkId, logId, taskId, timeEntryId, coiId, photo, receipt, spareReceipt, expenseId,
      contactId, spareContactId, jobId, spareJobId, costCodeId, spareCostCodeId, catalogItemId,
      estimateId, areaId, estimateLineId, proposalId, signatureId, budgetId, budgetLineId,
      changeOrderId, changeOrderLineId, draftInvoiceId, invoiceLineId, sentInvoiceId, paymentId,
    };
  });

  return { orgId, users, ...ids };
}

type Statement = (s: Seed) => [sql: string, params: unknown[]];
type Write = { cap: Capability; run: Statement };
export type TableRule = {
  /** When the entry covers only some rows of a table. */
  table?: string;
  where?: string;
  /** When not every column is selectable. */
  columns?: string;
  read: Capability;
  insert?: Write;
  update?: Write;
  remove?: Write;
};

const insert = (cap: Capability, table: string, columns: string, values: string, params: (s: Seed) => unknown[] = () => []): Write => ({
  cap,
  run: (s) => [`insert into public.${table} (organization_id, ${columns}) values ($1, ${values})`, [s.orgId, ...params(s)]],
});
const update = (cap: Capability, table: string, set: string, id: (s: Seed) => string): Write => ({
  cap,
  run: (s) => [`update public.${table} set ${set} where id = $1`, [id(s)]],
});
const remove = (cap: Capability, table: string, id: (s: Seed) => string): Write => ({
  cap,
  run: (s) => [`delete from public.${table} where id = $1`, [id(s)]],
});

/** Which capability reads and writes each table. A missing write means no user has the grant. */
export const SALES_TABLES: Record<string, TableRule> = {
  contacts: {
    read: "contacts.read",
    insert: insert("contacts.write", "contacts", "name", "'New'"),
    update: update("contacts.write", "contacts", "name = 'Renamed'", (s) => s.contactId),
    remove: remove("company.manage", "contacts", (s) => s.spareContactId),
  },
  jobs: {
    read: "jobs.read",
    insert: insert("jobs.write", "jobs", "customer_id, name", "$2, 'New'", (s) => [s.contactId]),
    update: update("jobs.write", "jobs", "name = 'Renamed'", (s) => s.jobId),
    remove: remove("jobs.write", "jobs", (s) => s.spareJobId),
  },
  cost_codes: {
    // codes carry no price: whoever reads costs needs them to file an expense
    read: "catalog.readCost",
    insert: insert("catalog.write", "cost_codes", "code, name", "'98-000', 'New'"),
    update: update("catalog.write", "cost_codes", "name = 'Renamed'", (s) => s.costCodeId),
    remove: remove("catalog.write", "cost_codes", (s) => s.spareCostCodeId),
  },
  catalog_items: {
    read: "catalog.read",
    insert: insert("catalog.write", "catalog_items", "name, cost_type, unit", "'New', 'labor', 'each'"),
    update: update("catalog.write", "catalog_items", "unit_cost_cents = 1", (s) => s.catalogItemId),
    remove: remove("catalog.write", "catalog_items", (s) => s.catalogItemId),
  },
  estimates: {
    read: "sales.read",
    insert: insert("sales.write", "estimates", "job_id", "$2", (s) => [s.jobId]),
    update: update("sales.write", "estimates", "notes = 'n'", (s) => s.estimateId),
  },
  estimate_areas: {
    read: "sales.read",
    insert: insert("sales.write", "estimate_areas", "estimate_id, name", "$2, 'New'", (s) => [s.estimateId]),
    update: update("sales.write", "estimate_areas", "name = 'Renamed'", (s) => s.areaId),
    remove: remove("sales.write", "estimate_areas", (s) => s.areaId),
  },
  estimate_lines: {
    read: "sales.read",
    insert: insert(
      "sales.write", "estimate_lines", "estimate_id, cost_type, description, unit, qty_mode, taxable",
      "$2, 'labor', 'New', 'each', 'manual', false", (s) => [s.estimateId],
    ),
    update: update("sales.write", "estimate_lines", "description = 'Renamed'", (s) => s.estimateLineId),
    remove: remove("sales.write", "estimate_lines", (s) => s.estimateLineId),
  },
  proposals: { read: "sales.read" },
  signatures: { read: "sales.read" },
  change_orders: {
    read: "sales.read",
    insert: insert("sales.write", "change_orders", "job_id, title", "$2, 'New'", (s) => [s.jobId]),
    update: update("sales.write", "change_orders", "title = 'Renamed'", (s) => s.changeOrderId),
    remove: remove("sales.write", "change_orders", (s) => s.changeOrderId),
  },
  change_order_lines: {
    read: "sales.read",
    insert: insert(
      "sales.write", "change_order_lines", "change_order_id, cost_type, description, unit, taxable",
      "$2, 'labor', 'New', 'each', false", (s) => [s.changeOrderId],
    ),
    update: update("sales.write", "change_order_lines", "description = 'Renamed'", (s) => s.changeOrderLineId),
    remove: remove("sales.write", "change_order_lines", (s) => s.changeOrderLineId),
  },
  budgets: { read: "sales.read" },
  budget_lines: {
    read: "sales.read",
    update: update("sales.write", "budget_lines", "notes = 'n'", (s) => s.budgetLineId),
  },
  invoices: {
    read: "sales.read",
    update: update("invoices.write", "invoices", "due_date = '2027-01-01'", (s) => s.draftInvoiceId),
    remove: remove("invoices.void", "invoices", (s) => s.draftInvoiceId),
  },
  invoice_lines: {
    read: "sales.read",
    update: update("invoices.write", "invoice_lines", "description = 'Renamed'", (s) => s.invoiceLineId),
  },
  payments: {
    read: "sales.read",
    insert: insert("payments.write", "payments", "invoice_id, amount_cents, method", "$2, 1, 'cash'", (s) => [s.sentInvoiceId]),
    remove: remove("payments.write", "payments", (s) => s.paymentId),
  },
};

export const FIELD_TABLES: Record<string, TableRule> = {
  job_expenses: {
    read: "expenses.read",
    insert: insert(
      "expenses.write", "job_expenses", "job_id, spent_on, cost_type, description, amount_cents",
      "$2, '2026-12-02', 'material', 'New', 1", (s) => [s.jobId],
    ),
    update: update("expenses.write", "job_expenses", "description = 'Renamed'", (s) => s.expenseId),
    remove: remove("company.manage", "job_expenses", (s) => s.expenseId),
  },
  "receipt files": {
    table: "files",
    where: "daily_log_id is null",
    read: "expenses.read",
    insert: insert(
      "expenses.write", "files", "job_id, storage_path, mime_type, size_bytes",
      "$2, $3, 'image/jpeg', 1", (s) => [s.jobId, `${s.orgId}/${s.jobId}/new.jpg`],
    ),
    // seeded by the server: nobody is its uploader
    remove: remove("company.manage", "files", (s) => s.spareReceipt.id),
  },
  "photo files": { table: "files", where: "daily_log_id is not null", read: "jobs.read" },
  daily_logs: {
    read: "jobs.read",
    insert: insert("logs.write", "daily_logs", "job_id, body", "$2, 'New'", (s) => [s.jobId]),
    // someone else's log; authors are covered by their own cases
    update: update("company.manage", "daily_logs", "body = 'Changed'", (s) => s.logId),
    remove: remove("company.manage", "daily_logs", (s) => s.logId),
  },
  tasks: {
    read: "tasks.read",
    insert: insert("tasks.write", "tasks", "job_id, title", "$2, 'New'", (s) => [s.jobId]),
    // assigned to nobody: a field user's own tasks are covered in tasks.test.ts
    update: update("tasks.write", "tasks", "title = 'Renamed'", (s) => s.taskId),
    remove: remove("tasks.write", "tasks", (s) => s.taskId),
  },
  // the seeded entry is the owner's; nobody writes the table, only the RPCs
  time_entries: { read: "time.readAll" },
  purchase_orders: {
    read: "po.read",
    insert: insert("po.write", "purchase_orders", "job_id, contact_id", "$2, $3", (s) => [s.jobId, s.contactSubId]),
    update: update("po.write", "purchase_orders", "scope = 'Changed'", (s) => s.purchaseOrderId),
    remove: remove("po.write", "purchase_orders", (s) => s.purchaseOrderId),
  },
  purchase_order_lines: {
    read: "po.read",
    insert: insert(
      "po.write", "purchase_order_lines", "purchase_order_id, cost_type, description, unit",
      "$2, 'labor', 'New', 'each'", (s) => [s.purchaseOrderId],
    ),
    update: update("po.write", "purchase_order_lines", "description = 'Renamed'", (s) => s.purchaseOrderLineId),
    remove: remove("po.write", "purchase_order_lines", (s) => s.purchaseOrderLineId),
  },
  bills: {
    read: "bills.read",
    insert: insert("bills.write", "bills", "job_id, contact_id, bill_date, amount_cents", "$2, $3, '2026-12-03', 1", (s) => [s.jobId, s.contactVendorId]),
    update: update("bills.approve", "bills", "status = 'approved'", (s) => s.billId),
  },
  bill_payments: {
    read: "bills.read",
    insert: insert("bills.pay", "bill_payments", "bill_id, amount_cents, method, paid_on", "$2, 1, 'cash', '2026-12-03'", (s) => [s.approvedBillId]),
    remove: remove("company.manage", "bill_payments", (s) => s.billPaymentId),
  },
  "outgoing lien_waivers": {
    table: "lien_waivers",
    where: "direction = 'outgoing'",
    read: "waivers.outgoing.prepare",
    insert: insert("waivers.outgoing.prepare", "lien_waivers", "job_id, direction, form, amount_cents, payment_id", "$2, 'outgoing', 'final', 1, $3", (s) => [s.jobId, s.waivedPaymentId]),
    update: update("waivers.outgoing.prepare", "lien_waivers", "contractor_name = 'Changed'", (s) => s.outgoingWaiverId),
    remove: remove("waivers.outgoing.prepare", "lien_waivers", (s) => s.outgoingWaiverId),
  },
  "incoming lien_waivers": {
    table: "lien_waivers",
    where: "direction = 'incoming'",
    read: "waivers.incoming.read",
    insert: insert("waivers.incoming.manage", "lien_waivers", "job_id, direction, form, amount_cents, contact_id, bill_payment_id", "$2, 'incoming', 'final', 100, $3, $4", (s) => [s.jobId, s.contactVendorId, s.waivedBillPaymentId]),
    update: update("waivers.incoming.manage", "lien_waivers", "contractor_name = 'Changed'", (s) => s.incomingWaiverId),
    remove: remove("waivers.incoming.manage", "lien_waivers", (s) => s.incomingWaiverId),
  },
  // the file path is not selectable, so the matrix names its columns
  // written only through the portal functions (vendor-portal.test.ts)
  vendor_portal_links: { read: "portal.manage", columns: "id" },
  contact_compliance_documents: {
    read: "coi.read",
    columns: "id",
    insert: insert(
      "coi.manage", "contact_compliance_documents", "contact_id, kind, storage_path, received_on, coverage, expires_on",
      "$2, 'coi', $3, '2026-12-03', 'auto', '2027-12-03'", (s) => [s.contactId, `${s.orgId}/${s.contactId}/${crypto.randomUUID()}.pdf`],
    ),
    update: update("coi.manage", "contact_compliance_documents", "status = 'accepted'", (s) => s.coiId),
  },
};

export const ALL_TABLES: Record<string, TableRule> = { ...SALES_TABLES, ...FIELD_TABLES };
