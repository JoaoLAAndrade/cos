import { useLocale, useTranslations } from "next-intl";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";
import { parseLocale } from "@/lib/locale";
import { isOverdue } from "@/lib/schedule/tasks";
import type { TaskStatus } from "@/lib/validation/task";

type Props = {
  task: { title: string; notes: string | null; status: TaskStatus; startOn: string | null; dueOn: string | null };
  today: string;
  /** Who does it, or on which job. */
  context?: React.ReactNode;
  children?: React.ReactNode;
};

/** A task in a list: title, state and dates. A late one stands out. */
export function TaskCard({ task, today, context, children }: Props) {
  const t = useTranslations("schedule");
  const locale = parseLocale(useLocale());
  const late = isOverdue(task, today);
  const dates = [...new Set([task.startOn, task.dueOn])].flatMap((d) => (d ? [formatDate(d, locale)] : []));

  return (
    <li aria-label={task.title} className={cn("flex flex-col gap-2 rounded-lg border p-3", late && "border-destructive bg-destructive/5")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("min-w-0 flex-1 font-medium break-words", task.status === "done" && "text-muted-foreground line-through")}>
          {task.title}
        </span>
        {late && <Badge variant="destructive">{t("overdue")}</Badge>}
        <Badge variant="secondary" data-testid="task-status">
          {t(`statuses.${task.status}`)}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground">{dates.join(" – ") || t("noDate")}</p>
      {context && <p className="text-sm break-words">{context}</p>}
      {task.notes && <p className="text-sm break-words whitespace-pre-wrap">{task.notes}</p>}
      {children}
    </li>
  );
}
