// Pure rules of the portal of subs and vendors: no database, no browser.

/** The orders a vendor sees: what was sent to them and what they accepted. */
export const PORTAL_ORDER_STATUSES = ["sent", "accepted"] as const;

export const canHavePortal = (contactType: string) => contactType === "sub" || contactType === "vendor";

export type LinkState = "none" | "active" | "expired" | "revoked";

/** For the screen inside the app. The portal itself asks the database. */
export function linkState(link: { expires_at: string; revoked_at: string | null } | null, now: Date): LinkState {
  if (!link) return "none";
  if (link.revoked_at) return "revoked";
  return new Date(link.expires_at) > now ? "active" : "expired";
}
