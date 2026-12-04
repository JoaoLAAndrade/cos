// Outgoing waivers: Skyrise releases its own lien to the client or builder who paid.
import { addressLines } from "../proposals/rules";
import type { WaiverFields, WaiverForm } from "./fill";

export type JobForWaiver = {
  name: string;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  property_city: string | null;
  property_county: string | null;
  property_owner_name: string | null;
  hired_by_name: string | null;
  property_legal_description: string | null;
};

/** The typed blanks of the form, as columns of lien_waivers. */
export const WAIVER_TEXT_FIELDS = [
  "contractor_name",
  "owner_name",
  "project_title",
  "work_description",
  "property_description",
  "city",
  "property_county",
  "county",
  "signer_company",
  "signer_address",
] as const;

export type WaiverTextField = (typeof WAIVER_TEXT_FIELDS)[number];
export type WaiverTexts = Record<WaiverTextField, string | null>;
export type WaiverRow = WaiverTexts & { form: WaiverForm; amount_cents: number; through_date: string | null };

const cut = (value: string | null | undefined, max: number) => (value ?? "").trim().slice(0, max);

/** What a new draft says, from the job. The office checks it before anyone signs. */
export function outgoingDefaults(job: JobForWaiver, customerName: string, org: { name: string; address: string | null }) {
  return {
    contractor_name: cut(job.hired_by_name || customerName, 200),
    owner_name: cut(job.property_owner_name || customerName, 200),
    project_title: cut(job.name, 200),
    // The document is always in English.
    work_description: "Construction labor and materials",
    property_description: cut(job.property_legal_description || addressLines(job), 2000),
    city: cut(job.property_city || job.city, 100),
    property_county: cut(job.property_county, 100),
    // Where it is signed: usually the county of the job, and editable.
    county: cut(job.property_county, 100),
    signer_company: cut(org.name, 200),
    signer_address: cut(org.address?.replace(/\s*\n\s*/g, ", "), 300),
  } satisfies Record<WaiverTextField, string>;
}

/** The final waiver releases everything: the contract and every accepted change order must be paid. */
export const isPaidInFull = (revisedCents: number | null, paidCents: number) =>
  revisedCents !== null && revisedCents > 0 && paidCents >= revisedCents;

/** A signed document has no blank left. */
export const missingFields = (row: WaiverTexts): WaiverTextField[] => WAIVER_TEXT_FIELDS.filter((name) => !row[name]?.trim());

export function waiverFieldsOf(row: WaiverRow, signedOn: string, signerName: string): WaiverFields {
  return {
    signCounty: row.county ?? "",
    contractorName: row.contractor_name ?? "",
    workDescription: row.work_description ?? "",
    projectTitle: row.project_title ?? "",
    city: row.city ?? "",
    propertyCounty: row.property_county ?? "",
    ownerName: row.owner_name ?? "",
    propertyDescription: row.property_description ?? "",
    amountCents: row.amount_cents,
    throughDate: row.through_date,
    signedOn,
    signerName,
    signerCompany: row.signer_company ?? "",
    signerAddress: row.signer_address ?? "",
  };
}
