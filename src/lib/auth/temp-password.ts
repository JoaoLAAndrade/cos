import { randomInt } from "node:crypto";

// No 0/O, 1/l/I: the password is read from a WhatsApp message and retyped.
const GROUPS = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789"];
const ALL = GROUPS.join("");
const LENGTH = 12;

export function generateTempPassword(): string {
  const pick = (chars: string) => chars[randomInt(chars.length)];
  for (;;) {
    const password = Array.from({ length: LENGTH }, () => pick(ALL)).join("");
    // Drawing again keeps every character uniformly random.
    if (GROUPS.every((group) => [...password].some((c) => group.includes(c)))) return password;
  }
}
