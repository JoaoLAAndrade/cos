import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";
import { ContactForm } from "../contact-form";
import { ComplianceSection } from "./compliance/section";
import { PortalSection } from "./portal/section";

export default async function ContactPage({ params }: PageProps<"/contacts/[id]">) {
  const { orgId, role } = await requireCapability("contacts.read");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const supabase = await createServerSupabase();
  const { data: contact, error } = await supabase
    .from("contacts")
    .select("*")
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`contact unavailable: ${error.message}`);
  if (!contact) notFound();
  const t = await getTranslations("contacts");

  return (
    <main className="flex w-full max-w-xl flex-col gap-4 p-4">
      <Link href="/contacts" className="text-sm underline">
        {t("back")}
      </Link>
      <h1 className="text-2xl font-semibold break-words">{contact.name}</h1>
      {can(role, "contacts.write") ? (
        <ContactForm key={contact.id} contact={contact} />
      ) : (
        <dl className="flex flex-col gap-3">
          <div>
            <dt className="text-sm text-muted-foreground">{t("phone")}</dt>
            <dd className="break-words">{contact.phone || "—"}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">{t("addressLine1")}</dt>
            <dd className="break-words">
              {[contact.address_line1, contact.address_line2, contact.city, contact.state, contact.zip].filter(Boolean).join(", ") || "—"}
            </dd>
          </div>
        </dl>
      )}
      <PortalSection orgId={orgId} role={role} contact={contact} />
      <ComplianceSection orgId={orgId} role={role} contact={contact} />
    </main>
  );
}
