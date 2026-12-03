import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";

export type AppRole = Database["public"]["Enums"]["app_role"];
export const APP_ROLES = ["owner", "admin", "pm", "field", "accounting"] as const satisfies readonly AppRole[];

export const canManageCompany = (role: string) => role === "owner" || role === "admin";

/** Roles someone may give to others; mirrors the memberships policies. */
export function assignableRoles(role: AppRole): AppRole[] {
  if (!canManageCompany(role)) return [];
  return APP_ROLES.filter((r) => r !== "owner" || role === "owner");
}

const newMemberSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  fullName: z.string().trim().min(1).max(200),
  role: z.enum(APP_ROLES),
});

export type NewMember = z.output<typeof newMemberSchema>;

const ERROR_BY_FIELD: Record<string, string> = { email: "invalidEmail", fullName: "fullNameRequired" };

export function parseNewMember(
  input: unknown,
): { ok: true; member: NewMember } | { ok: false; error: string } {
  const parsed = newMemberSchema.safeParse(input);
  if (parsed.success) return { ok: true, member: parsed.data };
  return { ok: false, error: ERROR_BY_FIELD[String(parsed.error.issues[0].path[0])] ?? "invalidInput" };
}
