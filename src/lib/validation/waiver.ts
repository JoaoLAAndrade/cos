import { z } from "zod";
import { WAIVER_TEXT_FIELDS, type WaiverTextField } from "../lien-waivers/outgoing";

const text = (max: number) => z.string().trim().max(max);
const MAX: Record<WaiverTextField, number> = {
  contractor_name: 200,
  owner_name: 200,
  project_title: 200,
  work_description: 1000,
  property_description: 2000,
  city: 100,
  property_county: 100,
  county: 100,
  signer_company: 200,
  signer_address: 300,
};

export const waiverMaxLength = MAX;

/** A draft may keep blanks. `through_date` only exists on the interim form. */
export const waiverDraftSchema = z.object({
  ...(Object.fromEntries(WAIVER_TEXT_FIELDS.map((name) => [name, text(MAX[name])])) as Record<WaiverTextField, ReturnType<typeof text>>),
  through_date: z.iso.date().nullable(),
});

export type WaiverDraftInput = z.input<typeof waiverDraftSchema>;

export function parseWaiverDraftForm(form: FormData): { ok: true; input: WaiverDraftInput } | { ok: false; error: string } {
  const value = (name: string) => String(form.get(name) ?? "");
  const parsed = waiverDraftSchema.safeParse({
    ...Object.fromEntries(WAIVER_TEXT_FIELDS.map((name) => [name, value(name)])),
    through_date: form.has("through_date") ? value("through_date") : null,
  });
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, error: parsed.error.issues[0].path[0] === "through_date" ? "invalidDate" : "invalidInput" };
}
