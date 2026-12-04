import type { AppRole } from "@/lib/auth/members";
import { can, type Capability } from "@/lib/auth/permissions";

// `key` names the label under jobs.tabs. Each tab has its own folder; the summary is the job itself.
const JOB_TABS = [
  { slug: "", key: "summary", capability: "jobs.read" },
  { slug: "schedule", key: "schedule", capability: "tasks.read" },
  { slug: "estimate", key: "estimate", capability: "sales.read" },
  { slug: "proposal", key: "proposal", capability: "sales.read" },
  // Without sales.read the budget screen shows cost only.
  { slug: "budget", key: "budget", capability: "costing.cost" },
  { slug: "change-orders", key: "changeOrders", capability: "sales.read" },
  { slug: "invoices", key: "invoices", capability: "sales.read" },
  { slug: "waivers", key: "waivers", capability: "waivers.outgoing.prepare" },
  { slug: "purchase-orders", key: "purchaseOrders", capability: "po.read" },
  { slug: "bills", key: "bills", capability: "bills.read" },
  { slug: "expenses", key: "expenses", capability: "expenses.read" },
  { slug: "costing", key: "costing", capability: "costing.cost" },
  { slug: "logs", key: "logs", capability: "jobs.read" },
] as const satisfies readonly { slug: string; key: string; capability: Capability }[];

export type JobTab = (typeof JOB_TABS)[number];

export const visibleJobTabs = (role: AppRole): JobTab[] => JOB_TABS.filter((tab) => can(role, tab.capability));

/** Which costing report a role gets. costing.cost includes the roles of costing.full, so full is asked first. */
export function costingView(role: AppRole): "full" | "cost" | null {
  if (can(role, "costing.full")) return "full";
  return can(role, "costing.cost") ? "cost" : null;
}
