// What a sub or vendor sees and signs. Cost only: every field is copied by name,
// so sell price and markup never leak. public.send_purchase_order compares it
// with the database.
import type { Customer, Job, Org } from "../documents/snapshot";
import type { Unit } from "../format";
import type { AppLocale } from "../locale";
import type { Cents } from "../money";
import { poTotals } from "./rules";

export type PoKind = "purchase_order" | "work_order";
export type PoLine = { description: string; qty: number; unit: Unit; unitCostCents: Cents; amountCents: Cents };

export type PurchaseOrderSnapshot = {
  org: Org;
  vendor: Customer;
  job: Job;
  number: string;
  kind: PoKind;
  language: AppLocale;
  issuedOn: string;
  scope: string | null;
  lines: PoLine[];
  totalCents: Cents;
};

export type PurchaseOrderInput = Omit<PurchaseOrderSnapshot, "lines" | "totalCents"> & {
  /** In the order they were read: sort_order, created_at, id. */
  lines: (PoLine & { sortOrder: number })[];
};

export function buildPurchaseOrderSnapshot(input: PurchaseOrderInput): PurchaseOrderSnapshot {
  const { org, vendor, job } = input;
  // stable sort: lines with the same position keep the order they were read in
  const lines = [...input.lines]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((l) => ({ description: l.description, qty: l.qty, unit: l.unit, unitCostCents: l.unitCostCents, amountCents: l.amountCents }));
  return {
    org: { name: org.name, address: org.address, phone: org.phone, license: org.license, logoPath: org.logoPath },
    vendor: { name: vendor.name, address: vendor.address, email: vendor.email, phone: vendor.phone },
    job: { name: job.name, address: job.address },
    number: input.number,
    kind: input.kind,
    language: input.language,
    issuedOn: input.issuedOn,
    scope: input.scope?.trim() || null,
    lines,
    totalCents: poTotals(lines).totalCents,
  };
}
