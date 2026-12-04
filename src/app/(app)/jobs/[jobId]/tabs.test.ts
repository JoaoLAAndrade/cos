import { describe, expect, it } from "vitest";
import { costingView, visibleJobTabs } from "./tabs";

const keys = (role: Parameters<typeof visibleJobTabs>[0]) => visibleJobTabs(role).map((tab) => tab.key);

describe("job tabs by role", () => {
  it("field sees only the summary and the daily logs", () => {
    expect(keys("field")).toEqual(["summary", "schedule", "logs"]);
  });

  it("pm sees no estimate, proposal, change orders or invoices, and reads sub waivers", () => {
    expect(keys("pm")).toEqual(["summary", "schedule", "budget", "waivers", "purchaseOrders", "bills", "expenses", "costing", "logs"]);
  });

  it.each(["owner", "admin", "accounting"] as const)("%s sees every tab", (role) => {
    expect(keys(role)).toEqual(["summary", "schedule", "estimate", "proposal", "budget", "changeOrders", "invoices", "waivers", "purchaseOrders", "bills", "expenses", "costing", "logs"]);
  });

  it("costing is full, cost only or nothing", () => {
    expect((["owner", "admin", "accounting", "pm", "field"] as const).map(costingView)).toEqual(["full", "full", "full", "cost", null]);
  });
});
