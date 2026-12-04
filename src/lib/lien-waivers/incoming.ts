// Incoming waivers: a sub releases its lien to Skyrise for what Skyrise paid.
import { addressLines } from "../proposals/rules";
import type { WaiverForm } from "./fill";
import { type JobForWaiver, missingFields, outgoingDefaults, type WaiverTexts } from "./outgoing";

type SubForWaiver = {
  name: string;
  company_name: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
};

/** Final once the purchase order is paid in full; a payment without an order is always interim. */
export const incomingForm = (orderTotalCents: number | null, orderPaidCents: number): WaiverForm =>
  orderTotalCents !== null && orderTotalCents > 0 && orderPaidCents >= orderTotalCents ? "final" : "interim";

/** What a new request says: the job as in an outgoing waiver, with us as the contractor and the sub as the signer. */
export function incomingDefaults(job: JobForWaiver, customerName: string, companyName: string, sub: SubForWaiver) {
  return {
    ...outgoingDefaults(job, customerName, { name: companyName, address: null }),
    contractor_name: companyName.trim().slice(0, 200),
    signer_company: (sub.company_name?.trim() || sub.name.trim()).slice(0, 200),
    signer_address: (addressLines(sub) ?? "").replace(/\s*\n\s*/g, ", ").slice(0, 300),
  };
}

/** The blanks the office must fill before the sub can sign; the sub types their own address. */
export const officeBlanks = (row: WaiverTexts) => missingFields(row).filter((name) => name !== "signer_address");
