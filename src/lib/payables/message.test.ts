import { describe, expect, it } from "vitest";
import { payBlockMessage } from "./message";

describe("payBlockMessage", () => {
  it("dates a COI that ran out, or runs out before the payment date, as MM/DD/YYYY", () => {
    expect(payBlockMessage({ reason: "coi_expired", expiresOn: "2026-12-02" }, "2026-12-03", "en")).toEqual({ error: "coiExpired", values: { date: "12/02/2026" } });
    expect(payBlockMessage({ reason: "coi_expired", expiresOn: "2026-12-10" }, "2026-12-03", "pt-BR")).toEqual({ error: "coiExpires", values: { date: "12/10/2026" } });
    expect(payBlockMessage({ reason: "no_w9" }, "2026-12-03", "en")).toEqual({ error: "noW9" });
    expect(payBlockMessage({ reason: "coi_missing" }, "2026-12-03", "en")).toEqual({ error: "coiMissing" });
  });
});
