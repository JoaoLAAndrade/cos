import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import { authErrorKey, newPasswordError } from "./forms";

describe("newPasswordError", () => {
  it("requires 8 characters", () => {
    expect(newPasswordError("1234567", "1234567")).toBe("passwordTooShort");
  });

  it("requires both fields to match", () => {
    expect(newPasswordError("12345678", "12345679")).toBe("passwordMismatch");
  });

  it("accepts a valid pair", () => {
    expect(newPasswordError("12345678", "12345678")).toBeNull();
  });
});

describe("authErrorKey", () => {
  it.each([
    ["invalid_credentials", "invalidCredentials"],
    ["same_password", "samePassword"],
    ["weak_password", "weakPassword"],
    ["over_request_rate_limit", "tooManyAttempts"],
    ["something_new", "generic"],
    [undefined, "generic"],
  ])("maps %s to %s", (code, key) => {
    expect(authErrorKey(code)).toBe(key);
    expect(en.auth.errors).toHaveProperty(key);
  });
});
