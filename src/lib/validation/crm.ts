import { z } from "zod";
import { parsePercentToBp } from "@/lib/settings/org";

export const CONTACT_TYPES = ["lead", "customer", "sub", "vendor"] as const;
export const JOB_STATUSES = [
  "lead", "estimating", "sold", "in_progress", "complete", "warranty", "lost",
] as const;

export const isUuid = (value: string) => z.guid().safeParse(value).success;

/** "Contains" pattern for ilike. PostgREST also reads `*` as a wildcard, so it matches any one character. */
export const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&").replaceAll("*", "_")}%`;

const optionalText = (max: number) => z.string().trim().max(max).nullable().transform((v) => v || null);
const requiredName = z.string().trim().min(1).max(200);
const optionalDate = z.union([z.literal("").transform(() => null), z.iso.date()]).nullable();
const address = {
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(100),
  state: optionalText(50),
  zip: optionalText(20),
};

export const contactSchema = z.object({
  type: z.enum(CONTACT_TYPES),
  name: requiredName,
  companyName: optionalText(200),
  email: z.union([z.literal("").transform(() => null), z.email()]).nullable(),
  phone: optionalText(50),
  notes: optionalText(5000),
  ...address,
});

// What the Georgia lien waiver asks about the property; blank means "use the client or job".
const waiverDetails = {
  propertyCity: optionalText(100).default(null),
  propertyCounty: optionalText(100).default(null),
  propertyOwnerName: optionalText(200).default(null),
  hiredByName: optionalText(200).default(null),
  propertyLegalDescription: optionalText(2000).default(null),
};

export const waiverDetailsSchema = z.object(waiverDetails);

export const jobSchema = z
  .object({
    customerId: z.guid(),
    name: requiredName,
    depositBp: z.int().min(0).max(10000),
    startDate: optionalDate,
    endDate: optionalDate,
    ...address,
    ...waiverDetails,
  })
  // ISO dates sort as text.
  .refine((job) => !job.startDate || !job.endDate || job.endDate >= job.startDate, {
    path: ["endBeforeStart"],
  });

export type ContactInput = z.input<typeof contactSchema>;
export type JobInput = z.input<typeof jobSchema>;
export type WaiverDetailsInput = z.input<typeof waiverDetailsSchema>;

const ERROR_BY_FIELD: Record<string, string> = {
  name: "nameRequired",
  email: "invalidEmail",
  customerId: "customerRequired",
  depositBp: "invalidPercent",
  startDate: "invalidDate",
  endDate: "invalidDate",
  endBeforeStart: "endBeforeStart",
};

type Parsed<T> = { ok: true; input: T } | { ok: false; error: string };

function parse<S extends z.ZodType>(schema: S, value: unknown): Parsed<z.output<S>> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, error: ERROR_BY_FIELD[String(parsed.error.issues[0].path[0])] ?? "invalidInput" };
}

const reader = (form: FormData) => (name: string) => String(form.get(name) ?? "");

const addressFields = (text: (name: string) => string) => ({
  addressLine1: text("addressLine1"),
  addressLine2: text("addressLine2"),
  city: text("city"),
  state: text("state"),
  zip: text("zip"),
});

export function parseContactForm(form: FormData) {
  const text = reader(form);
  return parse(contactSchema, {
    type: text("type"),
    name: text("name"),
    companyName: text("companyName"),
    email: text("email").trim(),
    phone: text("phone"),
    notes: text("notes"),
    ...addressFields(text),
  });
}

const waiverDetailsFields = (text: (name: string) => string) => ({
  propertyCity: text("propertyCity"),
  propertyCounty: text("propertyCounty"),
  propertyOwnerName: text("propertyOwnerName"),
  hiredByName: text("hiredByName"),
  propertyLegalDescription: text("propertyLegalDescription"),
});

export function parseWaiverDetailsForm(form: FormData) {
  return parse(waiverDetailsSchema, waiverDetailsFields(reader(form)));
}

export function parseJobForm(form: FormData) {
  const text = reader(form);
  return parse(jobSchema, {
    customerId: text("customerId"),
    name: text("name"),
    depositBp: parsePercentToBp(text("depositPercent")),
    startDate: text("startDate"),
    endDate: text("endDate"),
    ...addressFields(text),
    ...waiverDetailsFields(text),
  });
}
