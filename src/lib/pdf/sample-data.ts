// Fictitious documents used by the tests and by scripts/sample-pdf.ts.
import type { ChangeOrderSnapshot, InvoiceSnapshot, ProposalSnapshot } from "../documents/snapshot";
import type { WaiverFields } from "../lien-waivers/fill";
import type { PurchaseOrderSnapshot } from "../purchasing/snapshot";

export const logoPng = new Uint8Array(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAHgAAAAoCAIAAAC6iKlyAAAAaklEQVR42u3YMQ0AIAwAwe6IYEYBbnHJXgmMBHrJK7jxo495pb1aqQI0aNCgQYMGDRo0aNCgQYMGDRo06GegqwUaNGiBBg0aAWjQAg0aNIW/oU0l0KBBgwYNGjRo0KBBgwYNGjRo0KAP0Anznx2egsIjYAAAAABJRU5ErkJggg==",
    "base64",
  ),
);

const parties = () => ({
  org: { name: "Acme Construction", address: "100 Sample St, Atlanta, GA 30301", phone: "(555) 010-0100", license: "GA-12345", logoPath: null },
  customer: { name: "Jane Client", address: "200 Example Ave, Marietta, GA 30060", email: "jane@example.com", phone: "(555) 010-0200" },
  job: { name: "Kitchen remodel", address: "200 Example Ave, Marietta, GA 30060" },
});

export const proposal = (): ProposalSnapshot => ({
  ...parties(),
  number: "PRO-1001",
  language: "en",
  issuedOn: "2026-12-02",
  validUntil: "2027-01-01",
  areas: [
    {
      name: "Living Room",
      lines: [
        { description: "LVP flooring", qty: 236.4, unit: "sqft", unitPriceCents: 450, amountCents: 106380 },
        { description: "Floor installation labor", qty: 220, unit: "sqft", unitPriceCents: 180, amountCents: 39600 },
      ],
    },
  ],
  looseLines: [{ description: "Haul away debris", qty: 1, unit: "each", unitPriceCents: 4020, amountCents: 4020 }],
  totals: { subtotalCents: 150000, taxCents: 7000, totalCents: 157000 },
  linesHash: "0".repeat(64),
  depositBp: 5000,
  terms: "Work starts after the deposit is received. Payment is due as invoiced.",
});

export const changeOrder = (): ChangeOrderSnapshot => ({
  ...parties(),
  number: "CO-1001",
  language: "en",
  issuedOn: "2026-12-10",
  validUntil: "2027-01-09",
  description: "Add a closet in the hallway.",
  linesHash: "0".repeat(64),
  looseLines: [{ description: "Extra closet", qty: 40, unit: "sqft", unitPriceCents: 3000, amountCents: 120000 }],
  totals: { subtotalCents: 120000, taxCents: 0, totalCents: 120000 },
  terms: null,
});

export const invoice = (): InvoiceSnapshot => ({
  ...parties(),
  number: "INV-1001",
  kind: "deposit",
  language: "en",
  issuedOn: "2026-12-02",
  dueOn: "2026-12-16",
  lines: [{ description: "Deposit - PRO-1001", qty: 1, unit: "each", unitPriceCents: 75000, amountCents: 75000 }],
  totals: { subtotalCents: 75000, taxCents: 3500, totalCents: 78500, paidCents: 30000, balanceCents: 48500 },
});

export const purchaseOrder = (): PurchaseOrderSnapshot => {
  const { org, job } = parties();
  return {
    org,
    vendor: { name: "Ana Tile LLC", address: "300 Sub Rd, Decatur, GA 30030", email: "ana@example.com", phone: "(555) 010-0300" },
    job,
    number: "PO-1001",
    kind: "work_order",
    language: "en",
    issuedOn: "2026-12-03",
    scope: "Set the porcelain tile in the kitchen.",
    lines: [{ description: "Tile setting", qty: 220, unit: "sqft", unitCostCents: 350, amountCents: 77000 }],
    totalCents: 77000,
  };
};

export const waiver = (): WaiverFields => ({
  signCounty: "Cobb",
  contractorName: "Acme Construction",
  workDescription: "Tile and flooring labor and materials",
  projectTitle: "Kitchen remodel",
  city: "Marietta",
  propertyCounty: "Cobb",
  ownerName: "Jane Client",
  propertyDescription: "200 Example Ave, Marietta, GA 30060",
  amountCents: 1234567,
  throughDate: "2026-11-30",
  signedOn: "2026-12-03",
  signerName: "Maria Oliveira",
  signerCompany: "Ana Tile LLC",
  signerAddress: "100 Sample St, Atlanta, GA 30301",
});
