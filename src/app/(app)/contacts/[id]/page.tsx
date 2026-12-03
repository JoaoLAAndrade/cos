import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getActiveOrgId } from "@/lib/auth/active-org";
import { createServerSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation/crm";
import { ContactForm } from "../contact-form";

export default async function ContactPage({ params }: PageProps<"/contacts/[id]">) {
  const orgId = await getActiveOrgId();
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
      <ContactForm key={contact.id} contact={contact} />
    </main>
  );
}
