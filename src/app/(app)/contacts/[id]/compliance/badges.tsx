import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import type { AppRole } from "@/lib/auth/members";
import { can } from "@/lib/auth/permissions";
import { type ComplianceDoc, complianceAlerts, daysToCoiExpiry, payBlockReason } from "@/lib/compliance/status";

type Props = {
  contact: { id: string; type: string };
  docs: ComplianceDoc[];
  role: AppRole;
  today: string;
  /** The list has room only for what needs action now. */
  compact?: boolean;
};

const WARNING = "border-amber-500 text-amber-700 dark:text-amber-400";

export async function ComplianceBadges({ contact, docs, role, today, compact }: Props) {
  const t = await getTranslations("contacts.compliance.alerts");
  const seesW9 = can(role, "w9.manage");
  const alerts = complianceAlerts(contact, docs, today)
    // Without the right to read W-9s none comes back, so "missing" would mean nothing.
    .filter(({ kind }) => (kind !== "w9_missing" || seesW9) && (kind !== "workers_comp_missing" || !compact));
  const days = daysToCoiExpiry(contact, docs, today);
  const blocked = compact && seesW9 && payBlockReason(contact, docs, today) !== null;
  if (!alerts.length && !blocked) return null;

  return (
    <span data-testid="compliance-alerts" className="flex flex-wrap gap-1">
      {blocked && <Badge variant="destructive">{t("payBlocked")}</Badge>}
      {alerts.map(({ kind }) => {
        const red = kind === "coi_expired" || kind === "w9_missing";
        return (
          <Badge key={kind} variant={red ? "destructive" : "outline"} className={red ? undefined : WARNING}>
            {kind !== "coi_expiring" || days === null ? t(kind) : days === 0 ? t("coiExpiresToday") : t("coiExpiringDays", { days })}
          </Badge>
        );
      })}
    </span>
  );
}
