import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { requireCapability } from "@/lib/auth/active-org";
import { can } from "@/lib/auth/permissions";
import { createServerSupabase } from "@/lib/supabase/server";

// A home shortcut that needs a job sends `?next=`: the list then opens that screen.
const NEXT = ["estimate", "invoices", "expenses", "logs"] as const;

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const { orgId, role } = await requireCapability("jobs.read");
  const t = await getTranslations("jobs");
  const wanted = (await searchParams).next;
  const next = NEXT.find((screen) => screen === wanted);
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("jobs")
    .select("id, name, status, city, contacts(name)")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`jobs unavailable: ${error.message}`);

  return (
    <main className="flex w-full max-w-4xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {next && <p className="rounded-lg bg-brand-muted p-3 font-medium">{t(`pick.${next}`)}</p>}
      {can(role, "jobs.write") && (
        <Link href="/jobs/new" className={buttonVariants({ className: "self-start" })}>
          {t("new")}
        </Link>
      )}
      {data.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.map((job) => (
            <li key={job.id}>
              <Link
                href={next ? `/jobs/${job.id}/${next}` : `/jobs/${job.id}`}
                className="flex flex-col gap-1 rounded-lg border bg-card p-3 hover:bg-muted md:flex-row md:items-center md:gap-4"
              >
                <span className="min-w-0 flex-1 font-medium break-words">{job.name}</span>
                <span className="min-w-0 flex-1 text-sm break-words text-muted-foreground">
                  {[job.contacts?.name, job.city].filter(Boolean).join(" · ")}
                </span>
                <Badge variant="secondary">{t(`statuses.${job.status}`)}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
