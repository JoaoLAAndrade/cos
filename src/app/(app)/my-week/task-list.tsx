import Link from "next/link";
import type { MyTask } from "@/lib/schedule/server";
import { TaskCard } from "../jobs/[jobId]/schedule/task-card";
import { StatusButtons } from "../jobs/[jobId]/schedule/task-form";

/** My tasks as cards, each with its job and, for who may, the status buttons. */
export function MyTaskList({ tasks, today, changes }: { tasks: MyTask[]; today: string; changes: boolean }) {
  return (
    <ul className="flex flex-col gap-3">
      {tasks.map((task) => (
        <TaskCard
          key={task.id}
          task={task}
          today={today}
          context={
            <Link href={`/jobs/${task.jobId}/schedule`} className="underline">
              {task.jobName}
            </Link>
          }
        >
          {changes && <StatusButtons id={task.id} status={task.status} />}
        </TaskCard>
      ))}
    </ul>
  );
}
