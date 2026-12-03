// Pure rules of proposals and their public links: no database, no browser.
import { z } from "zod";
import type { ProposalInput } from "../documents/snapshot";
import type { Unit } from "../format";
import { parseLocale } from "../locale";

type Address = {
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
};

/** One line for the document. The state alone (it has a default) is not an address. */
export function addressLines(a: Address): string | null {
  if (!a.address_line1 && !a.city && !a.zip) return null;
  const region = [a.state, a.zip].filter(Boolean).join(" ");
  return [a.address_line1, a.address_line2, a.city, region].filter(Boolean).join(", ");
}

/** YYYY-MM-DD in the given time zone. */
export function todayIn(timeZone: string, now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** The last second of a calendar day in the given time zone. */
export function endOfDayIn(date: string, timeZone: string): Date {
  return instantIn(`${date}T23:59:59`, timeZone);
}

/** The instant at which the clocks of the time zone show "YYYY-MM-DDTHH:mm[:ss]". */
export function instantIn(wallTime: string, timeZone: string): Date {
  const asUtc = Date.parse(`${wallTime}Z`);
  const offset = (at: number) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(at);
    const n = (type: string) => Number(parts.find((p) => p.type === type)!.value);
    return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - at;
  };
  // The offset is read again at the corrected instant, for days that change the clock.
  return new Date(asUtc - offset(asUtc - offset(asUtc)));
}

export type ProposalRows = {
  org: {
    name: string; address: string | null; phone: string | null; license_number: string | null; logo_path: string | null;
    timezone: string; document_language: string; sales_tax_enabled: boolean; sales_tax_bp: number;
    proposal_valid_days: number; proposal_terms: string | null;
  };
  contact: Address & { name: string; email: string | null; phone: string | null };
  job: Address & { name: string; deposit_bp: number };
  estimate: { id: string; number: string; version: number };
  areas: { id: string; name: string; sort_order: number }[];
  lines: {
    area_id: string | null; description: string; qty: number; unit: Unit; unit_price_cents: number;
    cost_cents: number; price_cents: number; taxable: boolean; sort_order: number;
  }[];
};

/** The language is the company's document language, never the language of whoever clicks. */
export function proposalInput(rows: ProposalRows, number: string, now: Date): ProposalInput {
  const { org, contact, job } = rows;
  return {
    org: { name: org.name, address: org.address, phone: org.phone, license: org.license_number, logoPath: org.logo_path },
    customer: { name: contact.name, address: addressLines(contact), email: contact.email, phone: contact.phone },
    job: { name: job.name, address: addressLines(job) },
    estimate: rows.estimate,
    areas: rows.areas.map((a) => ({ id: a.id, name: a.name, sortOrder: a.sort_order })),
    lines: rows.lines.map((l) => ({
      areaId: l.area_id, description: l.description, qty: l.qty, unit: l.unit, unitPriceCents: l.unit_price_cents,
      costCents: l.cost_cents, priceCents: l.price_cents, taxable: l.taxable, sortOrder: l.sort_order,
    })),
    number,
    language: parseLocale(org.document_language),
    issuedOn: todayIn(org.timezone, now),
    validDays: org.proposal_valid_days,
    taxBp: org.sales_tax_enabled ? org.sales_tax_bp : null,
    depositBp: job.deposit_bp,
    terms: org.proposal_terms,
  };
}

export type ProposalState = "open" | "accepted" | "declined" | "revoked" | "expired";

export function proposalState(status: string, expiresAt: string, now: Date = new Date()): ProposalState {
  if (status !== "sent") return status as ProposalState;
  return Date.parse(expiresAt) > now.getTime() ? "open" : "expired";
}

/** 32 random bytes in base64url. */
export const isToken = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);

const PNG_PREFIX = "data:image/png;base64,";
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const signerName = z.string().trim().min(2).max(200);

const acceptSchema = z.object({
  signerName,
  // 700,000 base64 characters stay under the 512 KB limit of the bucket
  signaturePng: z.string().startsWith(PNG_PREFIX).max(700_000),
  consent: z.literal(true),
});

const declineSchema = z.object({ signerName, reason: z.string().trim().max(2000) });

const ACCEPT_ERRORS: Record<string, string> = { signerName: "nameRequired", signaturePng: "signatureRequired", consent: "consentRequired" };

type Failure = { ok: false; error: string };

export function parseAccept(input: unknown): { ok: true; signerName: string; image: Buffer } | Failure {
  const parsed = acceptSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: ACCEPT_ERRORS[String(parsed.error.issues[0].path[0])] ?? "generic" };
  const image = Buffer.from(parsed.data.signaturePng.slice(PNG_PREFIX.length), "base64");
  if (image.length < 100 || !PNG_MAGIC.every((byte, i) => image[i] === byte)) return { ok: false, error: "signatureRequired" };
  return { ok: true, signerName: parsed.data.signerName, image };
}

export function parseDecline(input: unknown): { ok: true; signerName: string; reason: string } | Failure {
  const parsed = declineSchema.safeParse(input);
  if (parsed.success) return { ok: true, ...parsed.data };
  return { ok: false, error: parsed.error.issues[0].path[0] === "reason" ? "reasonTooLong" : "nameRequired" };
}
