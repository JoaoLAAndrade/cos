// Fills the blanks of the Georgia statutory forms. The words live in ga-forms.ts.
import { formatDate, formatUSD } from "../format";
import type { Cents } from "../money";
import { GA_FINAL_BODY, GA_FINAL_TITLE, GA_INTERIM_BODY, GA_INTERIM_TITLE, GA_NOTICE } from "./ga-forms";

export type WaiverForm = "interim" | "final";

export type WaiverFields = {
  /** County where the waiver is signed. */
  signCounty: string;
  contractorName: string;
  workDescription: string;
  projectTitle: string;
  city: string;
  propertyCounty: string;
  ownerName: string;
  propertyDescription: string;
  amountCents: Cents;
  /** YYYY-MM-DD; required on the interim form, not printed on the final one. */
  throughDate: string | null;
  /** YYYY-MM-DD; empty on a draft. */
  signedOn: string;
  signerName: string;
  signerCompany: string;
  signerAddress: string;
};

export type FilledWaiver = { title: string; paragraphs: string[]; notice: string };

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const clean = (value: string) => value.replace(/\s+/g, " ").trim();

function calendarDay(value: string): { year: string; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const time = match ? Date.parse(`${value}T00:00:00Z`) : NaN;
  if (!match || Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new RangeError(`not a date: ${value}`);
  }
  return { year: match[1], month: Number(match[2]), day: Number(match[3]) };
}

/** An empty value leaves the blank of the form. */
export function fillGaWaiver(form: WaiverForm, f: WaiverFields): FilledWaiver {
  if (!Number.isSafeInteger(f.amountCents) || f.amountCents <= 0) throw new RangeError("a waiver needs a positive amount");
  const throughDate = clean(f.throughDate ?? "");
  if (form === "interim" && !throughDate) throw new RangeError("an interim waiver needs a through date");
  if (form === "interim") calendarDay(throughDate);
  const signed = clean(f.signedOn) ? calendarDay(clean(f.signedOn)) : null;

  const line = "_______________________";
  const blanks: Record<string, [value: string, blank: string]> = {
    signCounty: [f.signCounty, "__________"],
    contractorName: [f.contractorName, line],
    workDescription: [f.workDescription, line],
    projectTitle: [f.projectTitle, line],
    city: [f.city, "_________________"],
    propertyCounty: [f.propertyCounty, "_____________"],
    ownerName: [f.ownerName, line],
    propertyDescription: [f.propertyDescription, "____________________________________________________________________"],
    sum: [formatUSD(f.amountCents, "en"), ""],
    throughDate: [form === "interim" ? formatDate(throughDate, "en") : "", line],
    day: [signed ? String(signed.day) : "", "______"],
    month: [signed ? MONTHS[signed.month - 1] : "", "______________"],
    year: [signed?.year ?? "", "____"],
    signer: [[f.signerName, f.signerCompany].map(clean).filter(Boolean).join(", "), "_________________________"],
    signerAddress: [f.signerAddress, line],
  };
  const fill = (text: string) =>
    text.replace(/\{(\w+)\}/g, (_, token: string) => {
      const [value, blank] = blanks[token];
      return clean(value) || blank;
    });

  return {
    title: form === "interim" ? GA_INTERIM_TITLE : GA_FINAL_TITLE,
    paragraphs: (form === "interim" ? GA_INTERIM_BODY : GA_FINAL_BODY).map(fill),
    notice: GA_NOTICE,
  };
}
