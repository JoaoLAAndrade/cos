import "server-only";

const PAGE = 1000;

/** The API answers at most a page at a time: a total from a truncated list would be wrong. */
export async function all<T>(what: string, page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(`${what} unavailable: ${error.message}`);
    rows.push(...data!);
    if (data!.length < PAGE) return rows;
  }
}
