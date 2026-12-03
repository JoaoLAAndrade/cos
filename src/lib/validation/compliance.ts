import { z } from "zod";

export const TAX_CLASSIFICATIONS = ["individual", "c_corp", "s_corp", "partnership", "llc_c", "llc_s", "llc_p", "other"] as const;
export const TIN_TYPES = ["ssn", "ein"] as const;
export const COI_COVERAGES = ["general_liability", "workers_comp", "auto", "umbrella"] as const;

// An SSN or EIN typed where it must not be (same pattern as the database checks).
const FULL_TIN = /(^|[^0-9])([0-9]{3}[- .]?[0-9]{2}[- .]?[0-9]{4}|[0-9]{2}[- .]?[0-9]{7})([^0-9]|$)/;
const noTin = (max: number) => z.string().trim().max(max).refine((v) => !FULL_TIN.test(v), { message: "fullTin" });
const blankToNull = <T extends z.ZodType>(schema: T) => z.union([z.literal("").transform(() => null), z.null(), schema]);

// The full TIN is not a field: it stays inside the W-9 file.
export const w9Schema = z.object({
  receivedOn: z.iso.date(),
  legalName: noTin(200).pipe(z.string().min(1)),
  businessName: blankToNull(noTin(200)),
  taxClassification: z.enum(TAX_CLASSIFICATIONS),
  tinType: z.enum(TIN_TYPES),
  tinLast4: z.string().trim().regex(/^\d{4}$/),
  signedOn: blankToNull(z.iso.date()),
});

export const coiSchema = z.object({
  receivedOn: z.iso.date(),
  coverage: z.enum(COI_COVERAGES),
  insurer: blankToNull(z.string().trim().max(200)),
  policyNumber: blankToNull(z.string().trim().max(100)),
  expiresOn: z.iso.date(),
  limitCents: z.int().positive().nullable(),
});

export const reviewSchema = z.object({
  decision: z.enum(["accepted", "rejected"]),
  reason: blankToNull(noTin(500)),
});

export type W9Input = z.input<typeof w9Schema>;
export type CoiInput = z.input<typeof coiSchema>;
