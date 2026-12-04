import { describe, expect, it } from "vitest";
import { fillGaWaiver, type WaiverFields } from "./fill";
import { GA_SEAL_PARAGRAPH } from "./ga-forms";
import { waiver } from "../pdf/sample-data";

const text = (form: "interim" | "final", extra: Partial<WaiverFields> = {}) =>
  fillGaWaiver(form, { ...waiver(), ...extra }).paragraphs.join("\n");

describe("fillGaWaiver", () => {
  it("interim requires through date", () => {
    for (const throughDate of [null, "", "  "]) {
      expect(() => fillGaWaiver("interim", { ...waiver(), throughDate })).toThrow(RangeError);
    }
    expect(() => fillGaWaiver("final", { ...waiver(), throughDate: null })).not.toThrow();
  });

  it("final has no RETAINED AMOUNTS clause", () => {
    expect(text("interim")).toContain("RETAINED AMOUNTS");
    expect(text("final")).not.toContain("RETAINED AMOUNTS");
    expect(text("final")).not.toContain("THROUGH THE DATE OF");
  });

  it("amount prints as $12,345.67", () => {
    expect(text("interim", { amountCents: 1234567 })).toContain("UPON THE RECEIPT OF THE SUM OF $12,345.67, THE MECHANIC");
  });

  it("refuses an amount or a date it cannot print", () => {
    for (const amountCents of [0, -100, 1.5]) expect(() => fillGaWaiver("final", { ...waiver(), amountCents })).toThrow(RangeError);
    for (const bad of ["12/03/2026", "2026-02-30", "soon"]) {
      expect(() => fillGaWaiver("interim", { ...waiver(), throughDate: bad })).toThrow(RangeError);
      expect(() => fillGaWaiver("final", { ...waiver(), signedOn: bad })).toThrow(RangeError);
    }
  });

  it("keeps the blank of an empty field, as on a draft", () => {
    const draft = text("final", { signedOn: "", ownerName: " ", signerName: "", signerCompany: "", signerAddress: "" });
    expect(draft).toContain("AND IS OWNED BY _______________________ (NAME OF OWNER)");
    expect(draft).toContain("GIVEN UNDER HAND AND SEAL THIS ______ DAY OF ______________, ____.");
    expect(draft).toContain(`${GA_SEAL_PARAGRAPH}\n_________________________\n_______________________\n(WITNESS)\n_______________________\n(ADDRESS)`);
  });

  it("puts typed values on one line and does not read them as blanks", () => {
    expect(text("final", { ownerName: "Jane\n  {city} $& Client" })).toContain("AND IS OWNED BY Jane {city} $& Client (NAME OF OWNER)");
  });
});
