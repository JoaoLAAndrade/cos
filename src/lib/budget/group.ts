import type { Cents } from "../money";

export type CostCode = { id: string; code: string; name: string };

/** Budget lines under their cost code, in code order; lines without a code come last. */
export function groupByCostCode<L extends { cost_code_id: string | null; cost_cents: Cents; price_cents: Cents }>(
  lines: L[],
  codes: CostCode[],
) {
  const group = (code: CostCode | null, own: L[]) => ({
    code,
    lines: own,
    costCents: own.reduce((sum, l) => sum + l.cost_cents, 0),
    priceCents: own.reduce((sum, l) => sum + l.price_cents, 0),
  });
  const coded = [...codes]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((code) => group(code, lines.filter((l) => l.cost_code_id === code.id)));
  const rest = group(null, lines.filter((l) => !codes.some((c) => c.id === l.cost_code_id)));
  return [...coded, rest].filter((g) => g.lines.length > 0);
}
