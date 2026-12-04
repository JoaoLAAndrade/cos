import { getLocale, getTranslations } from "next-intl/server";
import { dayPart } from "@/lib/dashboard/metrics";
import { formatDate } from "@/lib/format";
import { parseLocale } from "@/lib/locale";

export async function Hero({ company, firstName, timeZone, now }: { company: string; firstName: string; timeZone: string; now: Date }) {
  const t = await getTranslations("home");
  const locale = parseLocale(await getLocale());
  const greeting = t(`greeting.${dayPart(now, timeZone)}`);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone }).format(now);

  return (
    <header className="relative flex flex-col gap-2 overflow-hidden rounded-2xl bg-sidebar p-5 text-sidebar-foreground md:p-8">
      {/* Floor planks rising to the right: decoration only. */}
      <svg aria-hidden viewBox="0 0 200 120" className="pointer-events-none absolute right-0 bottom-0 h-3/4 w-1/4 text-sidebar-primary opacity-25 md:h-full md:w-1/3" preserveAspectRatio="xMaxYMax slice">
        {[0, 1, 2, 3, 4].map((i) => (
          <rect key={i} x={40 + i * 32} y={96 - i * 22} width="28" height={24 + i * 22} fill="currentColor" />
        ))}
      </svg>
      <p className="relative text-xs font-semibold tracking-widest text-sidebar-primary uppercase">{t("slogan")}</p>
      <h1 data-testid="home-greeting" className="relative text-3xl font-bold break-words md:text-4xl">
        {firstName ? t("greetingName", { greeting, name: firstName }) : greeting}
      </h1>
      <p className="relative text-sidebar-foreground/85 first-letter:uppercase">
        {weekday} · {formatDate(now, locale)}
      </p>
      <h2 className="relative text-lg font-semibold break-words">{company}</h2>
    </header>
  );
}
