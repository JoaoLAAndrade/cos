import { describe, expect, it } from "vitest";
import { buildProposalSnapshot } from "../documents/snapshot";
import { addressLines, clientIp, isToken, parseAccept, parseDecline, proposalInput, proposalState, todayIn, endOfDayIn } from "./rules";
import { generateToken } from "../tokens";

const rows = {
  org: {
    name: "Skyrise", address: "1 Main St", phone: null, license_number: "GA-1", logo_path: null, timezone: "America/New_York",
    document_language: "en", sales_tax_enabled: false, sales_tax_bp: 700, proposal_valid_days: 30, proposal_terms: "Net 7",
  },
  contact: { name: "Ann", email: "ann@example.com", phone: null, address_line1: "2 Oak", address_line2: null, city: "Atlanta", state: "GA", zip: "30301" },
  job: { name: "Living room", deposit_bp: 5000, address_line1: null, address_line2: null, city: null, state: "GA", zip: null },
  estimate: { id: "e1", number: "EST-1001", version: 1 },
  areas: [],
  lines: [{ area_id: null, description: "Install", qty: 2, unit: "each" as const, unit_price_cents: 500, cost_cents: 600, price_cents: 1000, taxable: true, sort_order: 0 }],
};

describe("proposalInput", () => {
  it("proposal language defaults to org document language", () => {
    // 03:30 UTC is still the evening before in Georgia
    const input = proposalInput(rows, "PRO-1001", new Date("2026-12-03T03:30:00Z"));
    expect(input.language).toBe("en");
    expect(input.issuedOn).toBe("2026-12-02");
    expect(proposalInput({ ...rows, org: { ...rows.org, document_language: "pt-BR" } }, "PRO-1", new Date()).language).toBe("pt-BR");
  });

  it("uses sales tax only when it is on, and never shows cost", () => {
    const off = buildProposalSnapshot(proposalInput(rows, "PRO-1", new Date()));
    expect(off.totals).toEqual({ subtotalCents: 1000, taxCents: 0, totalCents: 1000 });
    const on = buildProposalSnapshot(proposalInput({ ...rows, org: { ...rows.org, sales_tax_enabled: true } }, "PRO-1", new Date()));
    expect(on.totals.taxCents).toBe(70);
    expect(JSON.stringify(on)).not.toMatch(/cost|markup|e1/i);
    expect(on.customer.address).toBe("2 Oak, Atlanta, GA 30301");
    expect(on.job.address).toBeNull();
  });
});

describe("addressLines", () => {
  it("is null with nothing but the default state", () => {
    expect(addressLines({ address_line1: null, address_line2: null, city: null, state: "GA", zip: null })).toBeNull();
  });
});

describe("dates", () => {
  it("knows today and the end of a day in the company time zone", () => {
    expect(todayIn("America/New_York", new Date("2026-07-01T03:00:00Z"))).toBe("2026-06-30");
    expect(endOfDayIn("2027-01-01", "America/New_York").toISOString()).toBe("2027-01-02T04:59:59.000Z");
    expect(endOfDayIn("2026-07-01", "America/New_York").toISOString()).toBe("2026-07-02T03:59:59.000Z");
  });
});

describe("proposalState", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  it("is open only while sent and not expired", () => {
    expect(proposalState("sent", "2026-12-02T12:00:01Z", now)).toBe("open");
    expect(proposalState("sent", "2026-12-02T12:00:00Z", now)).toBe("expired");
    expect(proposalState("revoked", "2027-01-01T00:00:00Z", now)).toBe("revoked");
    expect(proposalState("accepted", "2020-01-01T00:00:00Z", now)).toBe("accepted");
  });
});

// 1x1 transparent PNG, padded so it is as long as a real drawing
const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200)]).toString("base64")}`;

describe("public input", () => {
  it("accepts a name, a drawing and consent", () => {
    const ok = parseAccept({ signerName: "  Ann Lee ", signaturePng: png, consent: true });
    expect(ok.ok && ok.signerName).toBe("Ann Lee");
    expect(ok.ok && ok.image[0]).toBe(0x89);
  });

  it("rejects a short name, no consent, an empty or foreign image", () => {
    const good = { signerName: "Ann", signaturePng: png, consent: true };
    expect(parseAccept({ ...good, signerName: " a " })).toEqual({ ok: false, error: "nameRequired" });
    expect(parseAccept({ ...good, consent: false })).toEqual({ ok: false, error: "consentRequired" });
    for (const signaturePng of ["", "data:image/png;base64,", "data:image/svg+xml;base64,AAAA", `data:image/png;base64,${"A".repeat(400)}`, `data:image/png;base64,${"A".repeat(800_000)}`]) {
      expect(parseAccept({ ...good, signaturePng })).toEqual({ ok: false, error: "signatureRequired" });
    }
    expect(parseAccept(null)).toMatchObject({ ok: false });
  });

  it("declines with a name and an optional reason", () => {
    expect(parseDecline({ signerName: "Ann", reason: "" })).toEqual({ ok: true, signerName: "Ann", reason: "" });
    expect(parseDecline({ signerName: "", reason: "x" })).toEqual({ ok: false, error: "nameRequired" });
    expect(parseDecline({ signerName: "Ann", reason: "x".repeat(2001) })).toEqual({ ok: false, error: "reasonTooLong" });
  });

  it("recognises the shape of a token and the first forwarded address", () => {
    expect(isToken(generateToken())).toBe(true);
    expect(isToken("abc")).toBe(false);
    expect(clientIp("203.0.113.7, 10.0.0.1")).toBe("203.0.113.7");
    expect(clientIp(null)).toBeNull();
  });
});
