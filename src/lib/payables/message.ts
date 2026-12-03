import { formatDate } from "../format";
import type { AppLocale } from "../locale";
import type { PayBlock } from "./rules";

/** The key under bills.errors, and its values, that explain why a payment is blocked. */
export function payBlockMessage(block: PayBlock, today: string, locale: AppLocale): { error: string; values?: Record<string, string> } {
  if (block.reason === "no_w9") return { error: "noW9" };
  if (block.reason === "coi_missing") return { error: "coiMissing" };
  // A date still ahead means the policy runs out before the payment date.
  return { error: block.expiresOn < today ? "coiExpired" : "coiExpires", values: { date: formatDate(block.expiresOn, locale) } };
}
