import { describe, expect, it } from "vitest";
import { assignableRoles, canManageCompany, parseNewMember } from "./members";
import { generateTempPassword } from "./temp-password";

describe("temporary password", () => {
  it("has 12 characters with upper, lower and digit, and nothing that reads ambiguously", () => {
    for (let i = 0; i < 200; i++) {
      const password = generateTempPassword();
      expect(password).toMatch(/^[A-HJ-NP-Za-km-z2-9]{12}$/);
      expect(password).toMatch(/[A-Z]/);
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/[0-9]/);
    }
  });

  it("does not repeat", () => {
    expect(new Set(Array.from({ length: 100 }, generateTempPassword)).size).toBe(100);
  });
});

describe("roles", () => {
  it("only owner and admin manage the company", () => {
    expect(["owner", "admin", "pm", "field", "accounting"].filter(canManageCompany)).toEqual(["owner", "admin"]);
  });

  it("only an owner hands out the owner role", () => {
    expect(assignableRoles("owner")).toContain("owner");
    expect(assignableRoles("admin")).toEqual(["admin", "pm", "field", "accounting"]);
    expect(assignableRoles("pm")).toEqual([]);
  });
});

describe("new member", () => {
  it("normalises the fields", () => {
    expect(parseNewMember({ email: " Ana@Example.COM ", fullName: " Ana ", role: "pm" })).toEqual({
      ok: true,
      member: { email: "ana@example.com", fullName: "Ana", role: "pm" },
    });
  });

  it.each([
    [{ email: "nope", fullName: "Ana", role: "pm" }, "invalidEmail"],
    [{ email: "a@b.co", fullName: " ", role: "pm" }, "fullNameRequired"],
    [{ email: "a@b.co", fullName: "Ana", role: "king" }, "invalidInput"],
  ])("rejects %o with %s", (input, error) => {
    expect(parseNewMember(input)).toEqual({ ok: false, error });
  });
});
