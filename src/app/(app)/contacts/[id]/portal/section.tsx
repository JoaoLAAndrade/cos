import { getLocale, getTranslations } from "next-intl/server";
import type { AppRole } from "@/lib/auth/members";
import { can } from "@/lib/auth/permissions";
import { formatDate } from "@/lib/format";
import type { AppLocale } from "@/lib/locale";
import { canHavePortal, linkState } from "@/lib/portal/rules";
import { todayIn } from "@/lib/proposals/rules";
import { createServerSupabase } from "@/lib/supabase/server";
import { PortalForms } from "./forms";

type Props = { orgId: string; role: AppRole; contact: { id: string; type: string } };

export async function PortalSection({ orgId, role, contact }: Props) {
  if (!can(role, "portal.manage") || !canHavePortal(contact.type)) return null;
  const supabase = await createServerSupabase();
  const { data: link, error } = await supabase
    .from("vendor_portal_links")
    // the hash is not granted to users
    .select("expires_at, revoked_at, last_used_at")
    .eq("organization_id", orgId)
    .eq("contact_id", contact.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`portal link unavailable: ${error.message}`);
  const state = linkState(link, new Date());
  const t = await getTranslations("contacts.portal");
  const locale = (await getLocale()) as AppLocale;
  const date = (at: string) => formatDate(todayIn("America/New_York", new Date(at)), locale);

  return (
    <section className="flex flex-col gap-3 border-t pt-4">
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      <p className="text-sm text-muted-foreground">{t("help")}</p>
      <p data-testid="portal-state" className="text-sm">
        {t(`state.${state}`, { date: link ? date(link.expires_at) : "" })}
        {state === "active" && ` ${link!.last_used_at ? t("lastUsed", { date: date(link!.last_used_at) }) : t("neverUsed")}`}
      </p>
      <PortalForms contactId={contact.id} active={state === "active"} />
    </section>
  );
}
