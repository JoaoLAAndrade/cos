import { describe, expect, it } from "vitest";
import { APP_ROLES } from "./members";
import { assertCapability, CAPABILITIES, can, type Capability } from "./permissions";

const ALL = ["owner", "admin", "pm", "field", "accounting"];
const COMPANY = ["owner", "admin"];
const OFFICE = ["owner", "admin", "pm"];
const FINANCE = ["owner", "admin", "accounting"];
const NOT_FIELD = ["owner", "admin", "pm", "accounting"];

// Spec §6. Changing the matrix means changing this on purpose.
const MATRIX: Record<Capability, string[]> = {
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
};

const capabilities = Object.keys(MATRIX) as Capability[];

describe("role matrix", () => {
  it("matches the spec table", () => {
    expect(CAPABILITIES).toEqual(MATRIX);
  });

  it("owner has every capability", () => {
    expect(capabilities.filter((c) => !can("owner", c))).toEqual([]);
  });

  it("field has no money capability", () => {
    const money: Capability[] = [
      "sales.read", "invoices.write", "payments.write", "expenses.read", "costing.full", "costing.cost",
      "po.read", "bills.read", "catalog.readCost", "catalog.read", "dashboard.money",
    ];
    expect(money.filter((c) => can("field", c))).toEqual([]);
  });

  it("pm sees cost only", () => {
    expect(can("pm", "costing.cost")).toBe(true);
    expect(can("pm", "costing.full")).toBe(false);
    expect(can("pm", "sales.read")).toBe(false);
    expect(can("pm", "dashboard.money")).toBe(false);
  });

  it("accounting approves and pays bills", () => {
    expect(can("accounting", "bills.approve")).toBe(true);
    expect(can("accounting", "bills.pay")).toBe(true);
    expect(can("accounting", "payments.write")).toBe(true);
    expect(can("accounting", "sales.write")).toBe(false);
    expect(can("accounting", "catalog.write")).toBe(false);
    expect(can("accounting", "company.manage")).toBe(false);
  });

  it("only owner/admin sign outgoing waivers", () => {
    expect(APP_ROLES.filter((r) => can(r, "waivers.outgoing.sign"))).toEqual(["owner", "admin"]);
  });

  it("assertCapability refuses an action without the capability", () => {
    expect(assertCapability({ role: "field" }, "bills.pay")).toEqual({ ok: false, error: "forbidden" });
    expect(assertCapability({ role: "accounting" }, "bills.pay")).toBeNull();
  });
});
