import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { todayIn } from "@/lib/proposals/rules";
import { createServerSupabase } from "@/lib/supabase/server";
import { CONTACT_TYPES, likePattern } from "@/lib/validation/crm";
import { ComplianceBadges } from "./[id]/compliance/badges";
import { listComplianceDocs } from "./[id]/compliance/data";
import { ContactForm } from "./contact-form";

export default async function ContactsPage({ searchParams }: PageProps<"/contacts">) {
  const { orgId, role } = await requireCapability("contacts.read");
  const writes = can(role, "contacts.write");
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const type = CONTACT_TYPES.find((value) => value === params.type);
  const t = await getTranslations("contacts");

  const supabase = await createServerSupabase();
  let query = supabase
    .from("contacts")
    .select("id, type, name, company_name, email, phone")
    .eq("organization_id", orgId)
    .order("name");
  if (type) query = query.eq("type", type);
  if (q) query = query.ilike("name", likePattern(q));
  const { data, error } = await query;
  if (error) throw new Error(`contacts unavailable: ${error.message}`);

  const docs = can(role, "coi.read") ? await listComplianceDocs(orgId, role) : null;
  const today = todayIn("America/New_York", new Date());

  return (
    <main className="flex w-full max-w-4xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {writes && (
        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer font-medium">{t("new")}</summary>
          <div className="pt-4">
            <ContactForm />
          </div>
        </details>
      )}
      <form className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-40 flex-1 flex-col gap-2">
          <Label htmlFor="q">{t("search")}</Label>
          <Input id="q" name="q" type="search" defaultValue={q} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="filterType">{t("filterType")}</Label>
          <NativeSelect id="filterType" name="type" defaultValue={type ?? ""}>
            <option value="">{t("allTypes")}</option>
            {CONTACT_TYPES.map((value) => (
              <option key={value} value={value}>
                {t(`types.${value}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button type="submit" variant="outline">
          {t("filter")}
        </Button>
      </form>
      {data.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul data-testid="contact-list" className="flex flex-col gap-2">
          {data.map((contact) => (
            <li key={contact.id}>
              <Link
                href={`/contacts/${contact.id}`}
                className="flex flex-col gap-1 rounded-lg border p-3 hover:bg-muted md:flex-row md:items-center md:gap-4"
              >
                <span className="min-w-0 flex-1 font-medium break-words">{contact.name}</span>
                <span className="min-w-0 flex-1 text-sm break-words text-muted-foreground">
                  {/* Who cannot edit contacts gets the phone here and the address on the contact itself. */}
                  {(writes ? [contact.company_name, contact.phone, contact.email] : [contact.phone]).filter(Boolean).join(" · ")}
                </span>
                {docs && <ComplianceBadges contact={contact} docs={docs} role={role} today={today} compact />}
                <Badge variant="secondary">{t(`types.${contact.type}`)}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
