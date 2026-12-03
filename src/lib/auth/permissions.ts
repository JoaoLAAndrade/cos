import type { ActionResult } from "@/lib/action-result";
import { APP_ROLES, type AppRole } from "./members";

const ALL = APP_ROLES;
const COMPANY = ["owner", "admin"] as const;
const OFFICE = ["owner", "admin", "pm"] as const;
const FINANCE = ["owner", "admin", "accounting"] as const;
const NOT_FIELD = ["owner", "admin", "pm", "accounting"] as const;

/** Role matrix (Phase 2 spec §6). The RLS policies use the same roles. */
export const CAPABILITIES = {
  "company.manage": COMPANY,
  "contacts.read": ALL,
  "contacts.write": NOT_FIELD,
  "catalog.read": FINANCE,
  "catalog.write": COMPANY,
  "catalog.readCost": NOT_FIELD,
  "jobs.read": ALL,
  "jobs.write": COMPANY,
  "sales.read": FINANCE,
  "sales.write": COMPANY,
  "invoices.write": FINANCE,
  "invoices.void": COMPANY,
  "payments.write": FINANCE,
  "expenses.read": NOT_FIELD,
  "expenses.write": NOT_FIELD,
  // costing.cost includes everyone with costing.full: check costing.full first.
  "costing.full": FINANCE,
  "costing.cost": NOT_FIELD,
  "logs.write": ["owner", "admin", "pm", "field"],
  "tasks.read": ALL,
  "tasks.write": OFFICE,
  "time.own": ALL,
  "time.readAll": NOT_FIELD,
  "time.edit": OFFICE,
  "po.read": NOT_FIELD,
  "po.write": OFFICE,
  "bills.read": NOT_FIELD,
  "bills.write": NOT_FIELD,
  "bills.approve": FINANCE,
  "bills.pay": FINANCE,
  "w9.manage": FINANCE,
  "coi.read": NOT_FIELD,
  "coi.manage": FINANCE,
  "portal.manage": NOT_FIELD,
  "waivers.outgoing.prepare": FINANCE,
  "waivers.outgoing.sign": COMPANY,
  "waivers.incoming.read": NOT_FIELD,
  "waivers.incoming.manage": FINANCE,
  "report1099.read": FINANCE,
  "dashboard.money": FINANCE,
  "dashboard.profit": COMPANY,
} as const satisfies Record<string, readonly AppRole[]>;

export type Capability = keyof typeof CAPABILITIES;

export function can(role: AppRole, cap: Capability): boolean {
  return (CAPABILITIES[cap] as readonly AppRole[]).includes(role);
}

/** For server actions: `const denied = assertCapability(m, cap); if (denied) return denied;` */
export function assertCapability(m: { role: AppRole }, cap: Capability): ActionResult | null {
  return can(m.role, cap) ? null : { ok: false, error: "forbidden" };
}
