/**
 * The visitor's address, kept with a signature. The first two headers are written
 * by Vercel and cannot be forged there; x-forwarded-for is only the last resort.
 */
export function clientIp(h: { get(name: string): string | null }): string | null {
  for (const name of ["x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"]) {
    const first = h.get(name)?.split(",")[0].trim();
    if (first) return first;
  }
  return null;
}
