import { LanguageSwitcher } from "@/components/language-switcher";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";

type Props = { title: string; description?: string; children: React.ReactNode };

export function AuthCard({ title, description, children }: Props) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
      <LanguageSwitcher />
    </main>
  );
}
