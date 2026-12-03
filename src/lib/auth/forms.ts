export const MIN_PASSWORD_LENGTH = 8;

export function newPasswordError(password: string, confirm: string) {
  if (password.length < MIN_PASSWORD_LENGTH) return "passwordTooShort";
  if (password !== confirm) return "passwordMismatch";
  return null;
}

const KEY_BY_CODE: Record<string, string> = {
  invalid_credentials: "invalidCredentials",
  same_password: "samePassword",
  weak_password: "weakPassword",
  over_request_rate_limit: "tooManyAttempts",
};

/** Translation key (under auth.errors) for a Supabase Auth error code. */
export function authErrorKey(code: string | undefined): string {
  return KEY_BY_CODE[code ?? ""] ?? "generic";
}
