import { useTranslations } from "next-intl";
import { LanguageSwitcher } from "@/components/language-switcher";

export default function Home() {
  const t = useTranslations("common");

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">{t("appName")}</h1>
      <p className="text-lg">{t("tagline")}</p>
      <p className="max-w-md text-muted-foreground">{t("welcome")}</p>
      <LanguageSwitcher />
    </main>
  );
}
