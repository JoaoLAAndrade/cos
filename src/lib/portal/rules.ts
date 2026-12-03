// Pure rules of the portal of subs and vendors: no database, no browser.

/** The orders a vendor sees: what was sent to them and what they accepted. */
export const PORTAL_ORDER_STATUSES = ["sent", "accepted"] as const;

// A visitor's file travels through our server, and the host (Vercel) cuts any
// request above 4.5 MB: 4 MB leaves room for the rest of the form. Photos are
// shrunk in the browser, so only a very heavy PDF meets this.
export const PORTAL_MAX_BYTES = 4 * 1024 * 1024;

const SIGNATURES = [
  { mime: "application/pdf", extension: "pdf", bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { mime: "image/jpeg", extension: "jpg", bytes: [0xff, 0xd8, 0xff] },
  { mime: "image/png", extension: "png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
];

/** PDF, JPG or PNG by the first bytes of the file, whatever the browser claims. Anything else gives null. */
export function sniffFile(content: Uint8Array): { mime: string; extension: string } | null {
  const found = SIGNATURES.find((s) => s.bytes.every((byte, i) => content[i] === byte));
  return found ? { mime: found.mime, extension: found.extension } : null;
}

export const canHavePortal = (contactType: string) => contactType === "sub" || contactType === "vendor";

export type LinkState = "none" | "active" | "expired" | "revoked";

/** For the screen inside the app. The portal itself asks the database. */
export function linkState(link: { expires_at: string; revoked_at: string | null } | null, now: Date): LinkState {
  if (!link) return "none";
  if (link.revoked_at) return "revoked";
  return new Date(link.expires_at) > now ? "active" : "expired";
}

/** What a bill can be sent against: each order, then each job of theirs without one. */
export function billOptions(orders: { id: string; jobId: string; number: string; jobName: string }[], texts: { orderOption: string; jobOption: string }) {
  const label = (text: string, o: { number: string; jobName: string }) => text.replace("{number}", o.number).replace("{job}", o.jobName);
  const jobs = new Map(orders.map((o) => [o.jobId, o]));
  return [
    ...orders.map((o) => ({ value: `po:${o.id}`, label: label(texts.orderOption, o) })),
    ...[...jobs.values()].map((o) => ({ value: `job:${o.jobId}`, label: label(texts.jobOption, o) })),
  ];
}
