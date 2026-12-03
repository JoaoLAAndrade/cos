import en from "../../messages/en.json";
import ptBR from "../../messages/pt-BR.json";
import type { AppLocale } from "./locale";
import type { Cents } from "./money";

export type Unit = "sqft" | "lf" | "each" | "box" | "hour";

// Money, dates and numbers follow the US pattern in both languages.
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const quantity = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
const newYorkDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "2-digit",
  day: "2-digit",
  year: "numeric",
});

const UNIT_LABELS: Record<AppLocale, Record<Unit, string>> = {
  en: en.documents.units,
  "pt-BR": ptBR.documents.units,
};

export function formatUSD(cents: Cents, locale: AppLocale): string {
  void locale;
  return usd.format(cents / 100);
}

export function formatDate(value: Date | string, locale: AppLocale): string {
  void locale;
  // A date-only value is a calendar day: converting time zones would shift it.
  const dateOnly = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  if (dateOnly) return `${dateOnly[2]}/${dateOnly[3]}/${dateOnly[1]}`;
  return newYorkDate.format(new Date(value));
}

export function formatQty(qty: number, unit: Unit, locale: AppLocale): string {
  return `${quantity.format(qty)} ${UNIT_LABELS[locale][unit]}`;
}

/** "08:05 AM", on the clock of the given time zone. */
export function formatTime(value: Date | string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}
