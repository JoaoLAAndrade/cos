import "server-only";
import { todayIn } from "@/lib/proposals/rules";
import { createServerSupabase } from "@/lib/supabase/server";
import { build1099Report } from "./report-1099";

const PAGE = 1000;

/** The API answers at most a page at a time: a total from a truncated list would be wrong. */
async function all<T>(what: string, page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(`${what} unavailable: ${error.message}`);
    rows.push(...data!);
    if (data!.length < PAGE) return rows;
  }
}

/** The 1099-NEC report of a year, read as the user. Without a valid year: the current one in New York. */
export async function load1099Report(orgId: string, requested: unknown) {
  const year =
    typeof requested === "string" && /^20\d\d$/.test(requested)
      ? Number(requested)
      : Number(todayIn("America/New_York", new Date()).slice(0, 4));
  const supabase = await createServerSupabase();

  const [payments, contacts, w9s] = await Promise.all([
    all("bill payments", (from, to) =>
      supabase
        .from("bill_payments")
        .select("amount_cents, method, paid_on, bills!inner(contact_id)")
        .eq("organization_id", orgId)
        .gte("paid_on", `${year}-01-01`)
        .lte("paid_on", `${year}-12-31`)
        .order("id")
        .range(from, to),
    ),
    all("contacts", (from, to) =>
      supabase
        .from("contacts")
        .select("id, type, name, company_name, address_line1, address_line2, city, state, zip")
        .eq("organization_id", orgId)
        .eq("type", "sub")
        .order("id")
        .range(from, to),
    ),
    all("W-9 documents", (from, to) =>
      supabase
        .from("contact_compliance_documents")
        .select("contact_id, status, received_on, legal_name, business_name, tin_type, tin_last4, tax_classification")
        .eq("organization_id", orgId)
        .eq("kind", "w9")
        .eq("status", "accepted")
        .order("received_on", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
  ]);

  const rows = build1099Report(
    year,
    payments.map((p) => ({ contactId: p.bills.contact_id, amountCents: p.amount_cents, paidOn: p.paid_on, method: p.method })),
    contacts.map((c) => ({
      id: c.id,
      type: c.type,
      name: c.name,
      companyName: c.company_name,
      addressLine1: c.address_line1,
      addressLine2: c.address_line2,
      city: c.city,
      state: c.state,
      zip: c.zip,
    })),
    // The table's check guarantees these are filled on a W-9.
    w9s.map((d) => ({
      contactId: d.contact_id,
      status: d.status,
      receivedOn: d.received_on,
      legalName: d.legal_name!,
      businessName: d.business_name,
      tinType: d.tin_type!,
      tinLast4: d.tin_last4!,
      classification: d.tax_classification!,
    })),
  );
  return { year, rows };
}
