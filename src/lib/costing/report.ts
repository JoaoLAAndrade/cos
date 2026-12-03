import { divHalfUp, type Cents } from "../money";
import type { BillStatus } from "../payables/rules";
import type { COST_TYPES } from "../validation/catalog";

type CostType = (typeof COST_TYPES)[number];

export type CostingRow = {
  key: string;
  costCodeId: string | null;
  costType: CostType;
  budgetCents: Cents;
  actualCents: Cents;
  /** Budget minus actual: negative when over budget. */
  varianceCents: Cents;
};

export type JobCostingReport = {
  rows: CostingRow[];
  revisedContractCents: Cents;
  budgetCostCents: Cents;
  actualCostCents: Cents;
  /** Bills approved, paid or not; already part of actualCostCents. */
  billsApprovedCents: Cents;
  paidToVendorsCents: Cents;
  invoicedCents: Cents;
  collectedCents: Cents;
  /** Revised contract minus planned cost. */
  projectedProfitCents: Cents;
  /** Money received minus money spent. */
  currentProfitCents: Cents;
  projectedMarginBp: number;
  receivableCents: Cents;
};

type Source = { costCodeId: string | null; costType: CostType };

/** Bills that count as money spent: not waiting, refused or void. */
const SPENT_BILLS = ["approved", "partially_paid", "paid"];

export function jobCostingReport(i: {
  budgetLines: (Source & { costCents: Cents; priceCents: Cents })[];
  expenses: (Source & { amountCents: Cents })[];
  bills: (Source & { status: BillStatus; amountCents: Cents; paidCents: Cents })[];
  originalContractCents: Cents;
  changeOrdersCents: Cents;
  invoicedCents: Cents;
  collectedCents: Cents;
}): JobCostingReport {
  const rows = new Map<string, CostingRow>();
  // A cost code gathers every cost type under it; costType is then the first one seen.
  const row = ({ costCodeId, costType }: Source) => {
    const key = costCodeId ? `code:${costCodeId}` : `type:${costType}`;
    let found = rows.get(key);
    if (!found) rows.set(key, (found = { key, costCodeId, costType, budgetCents: 0, actualCents: 0, varianceCents: 0 }));
    return found;
  };
  for (const line of i.budgetLines) row(line).budgetCents += line.costCents;
  const bills = i.bills.filter((b) => SPENT_BILLS.includes(b.status));
  const spent = [...i.expenses, ...bills];
  for (const cost of spent) row(cost).actualCents += cost.amountCents;
  for (const r of rows.values()) r.varianceCents = r.budgetCents - r.actualCents;

  const revisedContractCents = i.originalContractCents + i.changeOrdersCents;
  const budgetCostCents = i.budgetLines.reduce((sum, l) => sum + l.costCents, 0);
  const actualCostCents = spent.reduce((sum, e) => sum + e.amountCents, 0);
  const projectedProfitCents = revisedContractCents - budgetCostCents;
  return {
    rows: [...rows.values()],
    revisedContractCents,
    budgetCostCents,
    actualCostCents,
    billsApprovedCents: bills.reduce((sum, b) => sum + b.amountCents, 0),
    paidToVendorsCents: bills.reduce((sum, b) => sum + b.paidCents, 0),
    invoicedCents: i.invoicedCents,
    collectedCents: i.collectedCents,
    projectedProfitCents,
    currentProfitCents: i.collectedCents - actualCostCents,
    projectedMarginBp: revisedContractCents > 0 ? divHalfUp(BigInt(projectedProfitCents) * 10000n, BigInt(revisedContractCents)) : 0,
    receivableCents: i.invoicedCents - i.collectedCents,
  };
}

/** Billed leaves out drafts (not sent yet) and void invoices. A draft that gets a payment stops being a draft. */
export function invoiceSums(invoices: { status: string; total_cents: Cents; paid_cents: Cents }[]) {
  const live = invoices.filter(({ status }) => status !== "void");
  return {
    invoicedCents: live.filter(({ status }) => status !== "draft").reduce((sum, i) => sum + i.total_cents, 0),
    collectedCents: live.reduce((sum, i) => sum + i.paid_cents, 0),
  };
}
