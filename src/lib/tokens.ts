// Server code only: node:crypto keeps this out of client bundles.
import { createHash, randomBytes } from "node:crypto";

/** Secret of a public link: 256 random bits. Shown once, never stored. */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

/** What the database keeps instead of the token. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
