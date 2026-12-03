import { describe, expect, it } from "vitest";
import { invoiceSums, jobCostingReport } from "./report";

const empty = {
  budgetLines: [],
  expenses: [],
  bills: [],
  originalContractCents: 0,
  changeOrdersCents: 0,
  invoicedCents: 0,
  collectedCents: 0,
};

describe("jobCostingReport", () => {
  it("costing counts approved bills, ignores submitted", () => {
    const bill = { costCodeId: "a", costType: "subcontractor" as const, amountCents: 1000, paidCents: 0 };
    const report = jobCostingReport({
      ...empty,
      expenses: [{ costCodeId: "a", costType: "material", amountCents: 50 }],
      bills: [
        { ...bill, status: "approved" },
        { ...bill, status: "partially_paid", amountCents: 2000, paidCents: 500 },
        { ...bill, status: "paid", amountCents: 3000, paidCents: 3000 },
        { ...bill, status: "submitted", amountCents: 7 },
        { ...bill, status: "rejected", amountCents: 11 },
        { ...bill, status: "void", amountCents: 13 },
      ],
      collectedCents: 10000,
    });
    expect([report.billsApprovedCents, report.paidToVendorsCents]).toEqual([6000, 3500]);
    expect(report.actualCostCents).toBe(6050);
    expect(report.rows).toMatchObject([{ key: "code:a", actualCents: 6050, varianceCents: -6050 }]);
    expect(report.currentProfitCents).toBe(3950);
  });

  it("puts an expense without a cost code on the line of its cost type", () => {
    const report = jobCostingReport({
      ...empty,
      budgetLines: [{ costCodeId: null, costType: "material", costCents: 20000, priceCents: 26000 }],
      expenses: [{ costCodeId: null, costType: "material", amountCents: 5000 }],
    });
    expect(report.rows).toEqual([
      { key: "type:material", costCodeId: null, costType: "material", budgetCents: 20000, actualCents: 5000, varianceCents: 15000 },
    ]);
  });

  it("has a negative variance when more was spent than planned", () => {
    const report = jobCostingReport({
      ...empty,
      budgetLines: [{ costCodeId: "a", costType: "labor", costCents: 1000, priceCents: 1500 }],
      expenses: [{ costCodeId: "a", costType: "labor", amountCents: 1250 }],
    });
    expect(report.rows[0].varianceCents).toBe(-250);
  });

  it("has margin 0 when the contract is 0", () => {
    const report = jobCostingReport({ ...empty, expenses: [{ costCodeId: null, costType: "other", amountCents: 700 }] });
    expect(report.projectedMarginBp).toBe(0);
    expect(report.currentProfitCents).toBe(-700);
  });

  it("adds up a whole job", () => {
    const report = jobCostingReport({
      budgetLines: [
        { costCodeId: "a", costType: "material", costCents: 100000, priceCents: 130000 },
        { costCodeId: "a", costType: "labor", costCents: 50000, priceCents: 75000 },
        { costCodeId: null, costType: "material", costCents: 20000, priceCents: 26000 },
      ],
      bills: [],
      expenses: [
        { costCodeId: "a", costType: "material", amountCents: 170000 },
        { costCodeId: null, costType: "material", amountCents: 5000 },
        { costCodeId: null, costType: "equipment", amountCents: 3000 },
      ],
      originalContractCents: 231000,
      changeOrdersCents: 50000,
      invoicedCents: 140500,
      collectedCents: 100000,
    });
    expect(report).toEqual({
      rows: [
        { key: "code:a", costCodeId: "a", costType: "material", budgetCents: 150000, actualCents: 170000, varianceCents: -20000 },
        { key: "type:material", costCodeId: null, costType: "material", budgetCents: 20000, actualCents: 5000, varianceCents: 15000 },
        { key: "type:equipment", costCodeId: null, costType: "equipment", budgetCents: 0, actualCents: 3000, varianceCents: -3000 },
      ],
      revisedContractCents: 281000,
      budgetCostCents: 170000,
      actualCostCents: 178000,
      billsApprovedCents: 0,
      paidToVendorsCents: 0,
      invoicedCents: 140500,
      collectedCents: 100000,
      projectedProfitCents: 111000,
      currentProfitCents: -78000,
      projectedMarginBp: 3950,
      receivableCents: 40500,
    });
  });
});

describe("invoiceSums", () => {
  it("leaves out drafts and void invoices from what was billed", () => {
    expect(
      invoiceSums([
        { status: "draft", total_cents: 1000, paid_cents: 0 },
        { status: "sent", total_cents: 2000, paid_cents: 0 },
        { status: "partially_paid", total_cents: 3000, paid_cents: 500 },
        { status: "paid", total_cents: 4000, paid_cents: 4000 },
        { status: "void", total_cents: 5000, paid_cents: 0 },
      ]),
    ).toEqual({ invoicedCents: 9000, collectedCents: 4500 });
  });
});
