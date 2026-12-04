// Yearly 1099-NEC report (spec §7.5). The app only reports: the accountant files
// with the IRS. It never holds a full TIN, only the last four digits.
import type { Cents } from "../money";
import { csvCell } from "../time/entries";

/**
 * Smallest yearly total that needs a 1099-NEC, by year of payment. Source: IRS
 * Publication 1099 (2026) and the Instructions for Forms 1099-MISC and 1099-NEC
 * (P.L. 119-21 raised it to $2,000 for payments made in 2026). From 2027 it is
 * adjusted for inflation: add the year here when the IRS publishes it.
 */
export const NEC_THRESHOLD_CENTS: Record<number, Cents> = { 2025: 60000, 2026: 200000 };

/** A year without an entry uses the nearest earlier one; before the table, its first. */
export function necThresholdCents(year: number): Cents {
  const years = Object.keys(NEC_THRESHOLD_CENTS).map(Number).sort((a, b) => a - b);
  return NEC_THRESHOLD_CENTS[years.findLast((y) => y <= year) ?? years[0]];
}

export type TaxClassification = "individual" | "c_corp" | "s_corp" | "partnership" | "llc_c" | "llc_s" | "llc_p" | "other";
export type TinType = "ssn" | "ein";

export type NecPayment = { contactId: string; amountCents: Cents; paidOn: string; method: string };
export type NecContact = {
  id: string;
  type: string;
  name: string;
  companyName: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
};
export type NecW9 = {
  contactId: string;
  status: string;
  receivedOn: string;
  legalName: string;
  businessName: string | null;
  tinType: TinType;
  tinLast4: string;
  classification: TaxClassification;
};
export type NecRow = {
  contactId: string;
  legalName: string;
  businessName: string | null;
  address: string;
  tinType: TinType | null;
  tinLast4: string | null;
  classification: TaxClassification | null;
  totalCents: Cents;
  needs1099: boolean;
  corpLikelyExempt: boolean;
  missingW9: boolean;
};

const CORPORATIONS: TaxClassification[] = ["c_corp", "s_corp", "llc_c", "llc_s"];

function address(c: NecContact): string {
  // Without a street, city or ZIP the default state alone is not an address.
  if (![c.addressLine1, c.city, c.zip].some(Boolean)) return "";
  return [c.addressLine1, c.addressLine2, c.city, [c.state, c.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}

/**
 * What each sub was paid in a calendar year. `paidOn` is already the New York
 * day. Card payments are left out: the processor reports them on a 1099-K.
 * `w9s` come newest first when two were received on the same day.
 */
export function build1099Report(year: number, payments: NecPayment[], contacts: NecContact[], w9s: NecW9[]): NecRow[] {
  const totals = new Map<string, Cents>();
  for (const p of payments) {
    if (p.method === "card" || !p.paidOn.startsWith(`${year}-`)) continue;
    totals.set(p.contactId, (totals.get(p.contactId) ?? 0) + p.amountCents);
  }
  const threshold = necThresholdCents(year);

  return contacts
    .filter((c) => c.type === "sub" && totals.has(c.id))
    .map((c) => {
      const w9 = w9s
        .filter((d) => d.contactId === c.id && d.status === "accepted")
        .sort((a, b) => b.receivedOn.localeCompare(a.receivedOn))[0];
      const totalCents = totals.get(c.id)!;
      return {
        contactId: c.id,
        legalName: w9?.legalName ?? c.name,
        businessName: w9 ? w9.businessName : c.companyName,
        address: address(c),
        tinType: w9?.tinType ?? null,
        tinLast4: w9?.tinLast4 ?? null,
        classification: w9?.classification ?? null,
        totalCents,
        needs1099: totalCents >= threshold,
        corpLikelyExempt: w9 !== undefined && CORPORATIONS.includes(w9.classification),
        missingW9: w9 === undefined,
      };
    })
    .sort((a, b) => a.legalName.localeCompare(b.legalName) || a.contactId.localeCompare(b.contactId));
}

/** The TIN as it may be shown: only the last four digits. */
export function maskedTin(type: TinType, last4: string): string {
  return type === "ssn" ? `XXX-XX-${last4}` : `XX-XXX${last4}`;
}

const yesNo = (value: boolean) => (value ? "yes" : "no");

/** The report for the accountant, in English. */
export function report1099Csv(year: number, rows: NecRow[]): string {
  const lines = rows.map((r) =>
    [
      String(year),
      csvCell(r.legalName),
      csvCell(r.businessName ?? ""),
      csvCell(r.address),
      r.tinType?.toUpperCase() ?? "",
      r.tinType ? maskedTin(r.tinType, r.tinLast4!) : "",
      r.classification ?? "",
      (r.totalCents / 100).toFixed(2),
      yesNo(r.needs1099),
      yesNo(r.corpLikelyExempt),
      yesNo(r.missingW9),
    ].join(","),
  );
  const header = "year,legal_name,business_name,address,tin_type,tin,classification,total_paid,needs_1099,likely_exempt_corporation,missing_w9";
  return [header, ...lines].map((line) => `${line}\r\n`).join("");
}
