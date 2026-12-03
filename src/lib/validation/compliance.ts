import { z } from "zod";
import { parseUSD } from "@/lib/money";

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

const ERROR_BY_FIELD: Record<string, string> = {
  tinLast4: "tinLast4",
  legalName: "legalName",
  receivedOn: "invalidDate",
  signedOn: "invalidDate",
  expiresOn: "invalidDate",
  limitCents: "invalidLimit",
};

export type ParsedComplianceForm =
  | { ok: true; kind: "w9"; data: z.output<typeof w9Schema> }
  | { ok: true; kind: "coi"; data: z.output<typeof coiSchema> }
  | { ok: false; error: string };

/** The compliance form, read by the browser before the upload and again by the server. */
export function parseComplianceForm(form: FormData): ParsedComplianceForm {
  const text = (name: string) => String(form.get(name) ?? "");
  const refused = (error: z.ZodError): ParsedComplianceForm => {
    const [issue] = error.issues;
    const field = String(issue.path[0]);
    return { ok: false, error: issue.message === "fullTin" ? "fullTin" : (ERROR_BY_FIELD[field] ?? "invalidInput") };
  };
  const values = (names: string[]) => Object.fromEntries(names.map((name) => [name, text(name)]));

  if (text("kind") === "w9") {
    const parsed = w9Schema.safeParse(values(["receivedOn", "legalName", "businessName", "taxClassification", "tinType", "tinLast4", "signedOn"]));
    return parsed.success ? { ok: true, kind: "w9", data: parsed.data } : refused(parsed.error);
  }
  if (text("kind") !== "coi") return { ok: false, error: "invalidInput" };
  const limit = text("limit").trim();
  const cents = limit ? parseUSD(limit) : null;
  if (limit && !cents) return { ok: false, error: "invalidLimit" };
  const parsed = coiSchema.safeParse({ ...values(["receivedOn", "coverage", "insurer", "policyNumber", "expiresOn"]), limitCents: cents });
  return parsed.success ? { ok: true, kind: "coi", data: parsed.data } : refused(parsed.error);
}
