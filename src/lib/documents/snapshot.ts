// What a client sees and signs. Frozen when the document is generated.
// Every field is copied by name: extra database columns (cost, markup, ids) never leak.
import { createHash } from "node:crypto";
import { estimateTotals } from "../estimating/calc";
import type { Unit } from "../format";
import type { InvoiceKind } from "../invoicing/calc";
import type { AppLocale } from "../locale";
import type { Cents } from "../money";

export type ClientLine = { description: string; qty: number; unit: Unit; unitPriceCents: Cents; amountCents: Cents };

export type Org = { name: string; address: string | null; phone: string | null; license: string | null; logoPath: string | null };
export type Customer = { name: string; address: string | null; email: string | null; phone: string | null };
export type Job = { name: string; address: string | null };

export type ProposalSnapshot = {
  org: Org;
  customer: Customer;
  job: Job;
  number: string;
  language: AppLocale;
  issuedOn: string;
  validUntil: string;
  areas: { name: string; lines: ClientLine[] }[];
  looseLines: ClientLine[];
  totals: { subtotalCents: Cents; taxCents: Cents; totalCents: Cents };
  /** `linesHash` of the lines the document was made from; the database compares it with its own. */
  linesHash: string;
  depositBp: number;
  terms: string | null;
};

export type ChangeOrderSnapshot = Omit<ProposalSnapshot, "areas" | "depositBp"> & { description: string };

export type InvoiceSnapshot = {
  org: Org;
  customer: Customer;
  job: Job;
  number: string;
  kind: InvoiceKind;
  language: AppLocale;
  issuedOn: string;
  dueOn: string;
  lines: ClientLine[];
  totals: { subtotalCents: Cents; taxCents: Cents; totalCents: Cents; paidCents: Cents; balanceCents: Cents };
};

export type ProposalInput = {
  org: Org;
  customer: Customer;
  job: Job;
  estimate: { id: string; number: string; version: number };
  areas: { id: string; name: string; sortOrder: number }[];
  lines: {
    areaId: string | null;
    description: string;
    qty: number;
    unit: Unit;
    unitPriceCents: Cents;
    costCents: Cents;
    priceCents: Cents;
    taxable: boolean;
    sortOrder: number;
  }[];
  number: string;
  language: AppLocale;
  /** YYYY-MM-DD */
  issuedOn: string;
  validDays: number;
  taxBp: number | null;
  depositBp: number;
  terms: string | null;
};

export type ChangeOrderInput = Omit<ProposalInput, "estimate" | "areas" | "lines" | "depositBp"> & {
  title: string;
  description: string | null;
  lines: Omit<ProposalInput["lines"][number], "areaId">[];
};

function addDays(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

const bySortOrder = (a: { sortOrder: number }, b: { sortOrder: number }) => a.sortOrder - b.sortOrder;

/** Hash of what each line says, in the order given. public.lines_hash computes the same. */
export function linesHash(lines: readonly Pick<ClientLine, "description" | "qty" | "unit" | "unitPriceCents">[]): string {
  return canonicalHash(lines.map((l) => ({ description: l.description, qty: l.qty, unit: l.unit, unitPriceCents: l.unitPriceCents })));
}

function clientLine(l: ChangeOrderInput["lines"][number]): ClientLine {
  return { description: l.description, qty: l.qty, unit: l.unit, unitPriceCents: l.unitPriceCents, amountCents: l.priceCents };
}

/** Everything both documents share. */
function documentBase(input: ProposalInput | ChangeOrderInput) {
  const { org, customer, job } = input;
  const totals = estimateTotals(input.lines, input.taxBp);
  return {
    org: { name: org.name, address: org.address, phone: org.phone, license: org.license, logoPath: org.logoPath },
    customer: { name: customer.name, address: customer.address, email: customer.email, phone: customer.phone },
    job: { name: job.name, address: job.address },
    number: input.number,
    language: input.language,
    issuedOn: input.issuedOn,
    validUntil: addDays(input.issuedOn, input.validDays),
    totals: { subtotalCents: totals.priceCents, taxCents: totals.taxCents, totalCents: totals.totalCents },
    // stable sort: lines with the same position keep the order they were read in
    linesHash: linesHash([...input.lines].sort(bySortOrder)),
    terms: input.terms,
  };
}

export function buildChangeOrderSnapshot(input: ChangeOrderInput): ChangeOrderSnapshot {
  return {
    ...documentBase(input),
    description: [input.title, input.description].map((t) => t?.trim()).filter(Boolean).join("\n\n"),
    looseLines: [...input.lines].sort(bySortOrder).map(clientLine),
  };
}

export function buildProposalSnapshot(input: ProposalInput): ProposalSnapshot {
  const areaIds = new Set(input.areas.map((a) => a.id));
  if (input.lines.some((l) => l.areaId !== null && !areaIds.has(l.areaId))) {
    throw new Error("line belongs to an area that is not part of this estimate");
  }

  const sorted = [...input.lines].sort(bySortOrder);
  const clientLines = (areaId: string | null) => sorted.filter((l) => l.areaId === areaId).map(clientLine);

  return {
    ...documentBase(input),
    areas: [...input.areas]
      .sort(bySortOrder)
      .map((a) => ({ name: a.name, lines: clientLines(a.id) }))
      .filter((a) => a.lines.length > 0),
    looseLines: clientLines(null),
    depositBp: input.depositBp,
  };
}

/** SHA-256 of the JSON with sorted keys: jsonb does not keep key order. */
export function canonicalHash(value: unknown): string {
  const json = JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
  return createHash("sha256").update(json).digest("hex");
}
