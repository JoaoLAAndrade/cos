// Pure rules of change orders: no database, no browser.
import { z } from "zod";
import type { ChangeOrderInput } from "../documents/snapshot";
import { type ProposalRows, proposalInput } from "../proposals/rules";

export const changeOrderSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).transform((text) => text || null),
});

export type ChangeOrderRows = Pick<ProposalRows, "org" | "contact"> & {
  job: Omit<ProposalRows["job"], "deposit_bp">;
  order: { title: string; description: string | null };
  lines: Omit<ProposalRows["lines"][number], "area_id">[];
};

/** Same company, client, language, dates, tax and terms as a proposal. */
export function changeOrderInput(rows: ChangeOrderRows, number: string, now: Date): ChangeOrderInput {
  const base = proposalInput(
    {
      ...rows,
      job: { ...rows.job, deposit_bp: 0 },
      estimate: { id: "", number: "", version: 1 },
      areas: [],
      lines: rows.lines.map((line) => ({ ...line, area_id: null })),
    },
    number,
    now,
  );
  return {
    org: base.org, customer: base.customer, job: base.job, number, language: base.language, issuedOn: base.issuedOn,
    validDays: base.validDays, taxBp: base.taxBp, terms: base.terms, lines: base.lines,
    title: rows.order.title, description: rows.order.description,
  };
}
