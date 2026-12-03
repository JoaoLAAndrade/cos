// What is wrong with a contact's W-9 and COI (spec §7.5). Computed on read; the
// guarantee against paying is the database (public.sub_payable_on).
export type ComplianceDoc = {
  contact_id: string;
  kind: "w9" | "coi";
  status: "pending_review" | "accepted" | "rejected";
  coverage: "general_liability" | "workers_comp" | "auto" | "umbrella" | null;
  expires_on: string | null;
};

type Contact = { id: string; type: string };

export type ComplianceAlert = {
  contactId: string;
  kind: "coi_expired" | "coi_expiring" | "w9_missing" | "workers_comp_missing" | "pending_review";
};

const EXPIRING_DAYS = 30;

const plusDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const hasW9 = (docs: ComplianceDoc[]) => docs.some((d) => d.kind === "w9" && d.status === "accepted");

/** The latest expiry among the accepted COIs of each coverage: a renewal replaces the old policy. */
function expiries(docs: ComplianceDoc[]): Map<string, string> {
  const latest = new Map<string, string>();
  for (const d of docs) {
    if (d.kind !== "coi" || d.status !== "accepted" || !d.coverage || !d.expires_on) continue;
    if (d.expires_on > (latest.get(d.coverage) ?? "")) latest.set(d.coverage, d.expires_on);
  }
  return latest;
}

/**
 * `docs` must be everything the viewer may read: for a role without w9.manage no
 * W-9 comes back, so its `w9_missing` means nothing and must not be shown.
 * A sub with no general liability COI at all is reported as `coi_expired`.
 */
export function complianceAlerts(contact: Contact, docs: ComplianceDoc[], today: string): ComplianceAlert[] {
  const own = docs.filter((d) => d.contact_id === contact.id);
  const latest = expiries(own);
  const dates = [...latest.values()];
  const sub = contact.type === "sub";
  const soon = plusDays(today, EXPIRING_DAYS);
  const found: Record<ComplianceAlert["kind"], boolean> = {
    coi_expired: dates.some((d) => d < today) || (sub && !latest.has("general_liability")),
    coi_expiring: dates.some((d) => d >= today && d <= soon),
    w9_missing: sub && !hasW9(own),
    workers_comp_missing: sub && !((latest.get("workers_comp") ?? "") >= today),
    pending_review: own.some((d) => d.status === "pending_review"),
  };
  return (Object.keys(found) as ComplianceAlert["kind"][]).filter((kind) => found[kind]).map((kind) => ({ contactId: contact.id, kind }));
}

/** Why a payment dated `paidOn` may not go to the contact; null when it may. */
export function payBlockReason(contact: Contact, docs: ComplianceDoc[], paidOn: string): "no_w9" | "coi_expired" | null {
  if (contact.type !== "sub") return null;
  const own = docs.filter((d) => d.contact_id === contact.id);
  if (!hasW9(own)) return "no_w9";
  return (expiries(own).get("general_liability") ?? "") >= paidOn ? null : "coi_expired";
}

/** Days until the nearest policy still valid runs out; null when none is within the alert window. */
export function daysToCoiExpiry(contact: Contact, docs: ComplianceDoc[], today: string): number | null {
  const soon = plusDays(today, EXPIRING_DAYS);
  const next = [...expiries(docs.filter((d) => d.contact_id === contact.id)).values()].filter((d) => d >= today && d <= soon).sort()[0];
  return next ? (Date.parse(next) - Date.parse(today)) / 86_400_000 : null;
}
