// `key` names the label under jobs.tabs. A task that builds a tab adds its own folder, which wins over [tab].
export const JOB_TABS = [
  { slug: "estimate", key: "estimate" },
  { slug: "proposal", key: "proposal" },
  { slug: "budget", key: "budget" },
  { slug: "change-orders", key: "changeOrders" },
  { slug: "invoices", key: "invoices" },
  { slug: "expenses", key: "expenses" },
  { slug: "costing", key: "costing" },
  { slug: "logs", key: "logs" },
] as const;
