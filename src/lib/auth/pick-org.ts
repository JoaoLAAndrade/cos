/** The company in the cookie if the user belongs to it, otherwise their first one. */
export function pickActiveOrg(cookieValue: string | undefined, orgIds: string[]): string | null {
  return orgIds.find((id) => id === cookieValue) ?? orgIds[0] ?? null;
}
