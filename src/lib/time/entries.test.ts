import { describe, expect, it } from "vitest";
import { hoursBetween, isForgotten, mapsUrl, summarize, toCsv, toLocalInput, zonedIso } from "./entries";

const entry = (clockInAt: string, clockOutAt: string | null, userId = "u1", jobId = "j1") => ({ userId, jobId, clockInAt, clockOutAt });
const week = { start: "2026-11-30", end: "2026-12-06" };

describe("hoursBetween", () => {
  it("gives hours with 2 decimals", () => {
    expect(hoursBetween("2026-12-03T13:00:00Z", "2026-12-03T21:30:00Z")).toBe(8.5);
    expect(hoursBetween("2026-12-03T13:00:00Z", "2026-12-03T13:20:00Z")).toBe(0.33);
  });
});

describe("summarize", () => {
  it("entry crossing midnight counts one day (date of clock in)", () => {
    // 11 PM on Dec 3 to 3 AM on Dec 4, New York
    expect(summarize([entry("2026-12-04T04:00:00Z", "2026-12-04T08:00:00Z")], { start: "2026-12-03", end: "2026-12-03" })).toEqual([
      { userId: "u1", jobId: "j1", hours: 4, days: 1 },
    ]);
  });

  it("two entries same day same job = 1 day", () => {
    const rows = summarize([entry("2026-12-03T13:00:00Z", "2026-12-03T17:00:00Z"), entry("2026-12-03T18:00:00Z", "2026-12-03T22:15:00Z")], week);
    expect(rows).toEqual([{ userId: "u1", jobId: "j1", hours: 8.25, days: 1 }]);
  });

  it("splits by person and job", () => {
    const rows = summarize(
      [
        entry("2026-12-01T13:00:00Z", "2026-12-01T14:00:00Z"),
        entry("2026-12-02T13:00:00Z", "2026-12-02T14:00:00Z"),
        entry("2026-12-02T15:00:00Z", "2026-12-02T17:00:00Z", "u1", "j2"),
        entry("2026-12-02T13:00:00Z", "2026-12-02T16:00:00Z", "u2"),
      ],
      week,
    );
    expect(rows).toEqual([
      { userId: "u1", jobId: "j1", hours: 2, days: 2 },
      { userId: "u1", jobId: "j2", hours: 2, days: 1 },
      { userId: "u2", jobId: "j1", hours: 3, days: 1 },
    ]);
  });

  it("keeps only entries whose clock in date is in the range, in the given zone", () => {
    const rows = summarize(
      [
        entry("2026-11-30T04:59:00Z", "2026-11-30T06:00:00Z"), // Sunday 11:59 PM in New York: out
        entry("2026-12-07T04:00:00Z", "2026-12-07T05:00:00Z"), // Sunday 11 PM in New York: in
        entry("2026-12-07T05:00:00Z", "2026-12-07T06:00:00Z"), // Monday: out
      ],
      week,
    );
    expect(rows).toEqual([{ userId: "u1", jobId: "j1", hours: 1, days: 1 }]);
  });

  it("an open entry counts the day but no hours", () => {
    expect(summarize([entry("2026-12-03T13:00:00Z", null)], week)).toEqual([{ userId: "u1", jobId: "j1", hours: 0, days: 1 }]);
  });

  it("rounds the total, not each entry", () => {
    // three entries of 20 minutes are 1 hour, not 0.99
    const rows = summarize(
      ["13", "14", "15"].map((h) => entry(`2026-12-03T${h}:00:00Z`, `2026-12-03T${h}:20:00Z`)),
      week,
    );
    expect(rows[0].hours).toBe(1);
  });
});

describe("isForgotten", () => {
  const now = new Date("2026-12-04T03:00:00Z");
  it("forgotten after 14h", () => {
    expect(isForgotten(entry("2026-12-03T12:59:00Z", null), now)).toBe(true);
    expect(isForgotten(entry("2026-12-03T13:00:00Z", null), now)).toBe(false);
    expect(isForgotten(entry("2026-12-01T13:00:00Z", "2026-12-02T13:00:00Z"), now)).toBe(false);
  });
});

describe("mapsUrl", () => {
  it("links to the free map search", () => {
    expect(mapsUrl(33.749, -84.388)).toBe("https://www.google.com/maps?q=33.749,-84.388");
  });
});

describe("toCsv", () => {
  it("writes name,job,hours,days", () => {
    expect(toCsv([{ name: "Ana", job: "Deck", hours: 8.5, days: 1 }])).toBe("name,job,hours,days\r\nAna,Deck,8.50,1\r\n");
    expect(toCsv([])).toBe("name,job,hours,days\r\n");
  });

  it("quotes commas, quotes and line breaks", () => {
    expect(toCsv([{ name: 'Joe "J" Doe', job: "Kitchen, bath\nand deck", hours: 1, days: 1 }])).toBe(
      'name,job,hours,days\r\n"Joe ""J"" Doe","Kitchen, bath\nand deck",1.00,1\r\n',
    );
  });

  it("does not let a name run as a spreadsheet formula", () => {
    for (const text of ["=1+1", "+1", "-1", "@SUM(A1)", "\tx"]) {
      expect(toCsv([{ name: text, job: "J", hours: 1, days: 1 }]).split("\r\n")[1], text).toBe(`'${text},J,1.00,1`);
    }
  });
});

describe("wall clock of the company", () => {
  it("reads a typed time in the company time zone, summer and winter", () => {
    expect(zonedIso("2026-12-03T08:00", "America/New_York")).toBe("2026-12-03T13:00:00.000Z");
    expect(zonedIso("2026-07-03T08:00", "America/New_York")).toBe("2026-07-03T12:00:00.000Z");
  });

  it("writes an instant back as the value of a datetime-local field", () => {
    expect(toLocalInput("2026-12-04T04:30:45Z", "America/New_York")).toBe("2026-12-03T23:30");
  });
});
