import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Field } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireCapability } from "@/lib/auth/active-org";
import { formatUSD } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { maskedTin, necThresholdCents } from "@/lib/tax/report-1099";
import { load1099Report } from "@/lib/tax/server";

export default async function Report1099Page({ searchParams }: PageProps<"/reports/1099">) {
  const { orgId } = await requireCapability("report1099.read");
  const t = await getTranslations("reports.nec");
  const tc = await getTranslations("contacts.compliance");
  const locale = parseLocale(await getLocale());
  const { year, rows } = await load1099Report(orgId, (await searchParams).year);

  return (
    <main className="flex w-full max-w-4xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-sm text-muted-foreground">{t("help")}</p>
      {/* The key refills the field when the year in the address changes. */}
      <form key={year} className="flex items-end gap-3">
        <Field id="year" label={t("year")}>
          <Input id="year" name="year" type="number" min={2000} max={2099} defaultValue={year} required />
        </Field>
        <Button type="submit" className="h-10">
          {t("show")}
        </Button>
      </form>
      <p className="text-sm">{t("threshold", { year: String(year), amount: formatUSD(necThresholdCents(year), locale) })}</p>

      {rows.length === 0 ? (
        <p className="text-muted-foreground">{t("none")}</p>
      ) : (
        <>
          <a href={`/api/reports/1099.csv?year=${year}`} download className="underline">
            {t("csv")}
          </a>
          <ul data-testid="report-1099" className="flex flex-col gap-3">
            {rows.map((row) => (
              <li
                key={row.contactId}
                aria-label={row.legalName}
                className={`flex flex-col gap-1 rounded-lg border p-3 break-words ${row.missingW9 ? "border-destructive" : ""}`}
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <Link href={`/contacts/${row.contactId}`} className="font-medium underline">
                    {row.legalName}
                  </Link>
                  <p>
                    <span className="text-sm text-muted-foreground">{t("total")}: </span>
                    <span className="font-medium">{formatUSD(row.totalCents, locale)}</span>
                  </p>
                </div>
                {row.businessName && <p className="text-sm">{row.businessName}</p>}
                <p className="text-sm text-muted-foreground">{row.address || t("noAddress")}</p>
                {!row.missingW9 && (
                  <p className="text-sm">
                    {tc(`tinTypes.${row.tinType!}`)} {maskedTin(row.tinType!, row.tinLast4!)} · {tc(`classifications.${row.classification!}`)}
                  </p>
                )}
                <p className={row.needs1099 ? "text-sm font-semibold" : "text-sm"}>{row.needs1099 ? t("needs") : t("below")}</p>
                {row.corpLikelyExempt && <p className="text-sm">{t("corpExempt")}</p>}
                {row.missingW9 && <p className="text-sm font-medium text-destructive">{t("missingW9")}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
