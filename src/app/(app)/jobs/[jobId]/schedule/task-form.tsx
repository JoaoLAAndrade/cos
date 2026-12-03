"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Field } from "@/components/form-fields";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { TASK_STATUSES, type TaskStatus } from "@/lib/validation/task";
import { deleteTask, setTaskStatus, upsertTask } from "./actions";

export type Assignee = { id: string; name: string };
export type EditableTask = {
  id: string;
  title: string;
  notes: string | null;
  status: TaskStatus;
  startOn: string | null;
  dueOn: string | null;
  assigneeUserId: string | null;
  assigneeContactId: string | null;
};
type Props = { jobId: string; members: Assignee[]; subs: Assignee[]; task?: EditableTask };

/** Adds a task, or changes `task`. */
export function TaskForm({ jobId, members, subs, task }: Props) {
  const t = useTranslations("schedule");
  // A new key empties the fields after adding.
  const [saved, setSaved] = useState(0);
  const prefix = task?.id ?? "new";
  const assignee = task?.assigneeUserId ? `user:${task.assigneeUserId}` : task?.assigneeContactId ? `contact:${task.assigneeContactId}` : "";

  async function submit(form: FormData) {
    const text = (name: string) => String(form.get(name) ?? "");
    // One list for both kinds of assignee, so a task never gets two.
    const [kind, id = ""] = text("assignee").split(":");
    const result = await upsertTask(jobId, task?.id ?? null, {
      title: text("title"),
      notes: text("notes"),
      status: text("status") as TaskStatus,
      startOn: text("startOn"),
      dueOn: text("dueOn"),
      assigneeUserId: kind === "user" ? id : "",
      assigneeContactId: kind === "contact" ? id : "",
    });
    if (result.ok && !task) setSaved((n) => n + 1);
    return result;
  }

  return (
    <SettingsForm key={saved} action={(_, form) => submit(form)} errors="schedule.errors" className="flex flex-col gap-3">
      {(pending) => (
        <>
          <Field id={`${prefix}-title`} label={t("taskTitle")}>
            <Input id={`${prefix}-title`} name="title" defaultValue={task?.title} maxLength={200} required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id={`${prefix}-start`} label={t("start")}>
              <Input id={`${prefix}-start`} name="startOn" type="date" defaultValue={task?.startOn ?? ""} />
            </Field>
            <Field id={`${prefix}-due`} label={t("due")}>
              <Input id={`${prefix}-due`} name="dueOn" type="date" defaultValue={task?.dueOn ?? ""} />
            </Field>
          </div>
          <Field id={`${prefix}-assignee`} label={t("assignee")}>
            <NativeSelect id={`${prefix}-assignee`} name="assignee" defaultValue={assignee} className="h-10">
              <option value="">{t("nobody")}</option>
              <optgroup label={t("team")}>
                {members.map((m) => (
                  <option key={m.id} value={`user:${m.id}`}>
                    {m.name}
                  </option>
                ))}
              </optgroup>
              {subs.length > 0 && (
                <optgroup label={t("subs")}>
                  {subs.map((s) => (
                    <option key={s.id} value={`contact:${s.id}`}>
                      {`${s.name} (${t("sub")})`}
                    </option>
                  ))}
                </optgroup>
              )}
            </NativeSelect>
          </Field>
          {task ? (
            <Field id={`${prefix}-status`} label={t("status")}>
              <NativeSelect id={`${prefix}-status`} name="status" defaultValue={task.status} className="h-10">
                {TASK_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {t(`statuses.${status}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : (
            <input type="hidden" name="status" value="todo" />
          )}
          <Field id={`${prefix}-notes`} label={t("notes")}>
            <Textarea id={`${prefix}-notes`} name="notes" defaultValue={task?.notes ?? ""} maxLength={5000} rows={2} />
          </Field>
          <Button type="submit" disabled={pending} className="h-10">
            {pending ? t("saving") : task ? t("saveChanges") : t("add")}
          </Button>
        </>
      )}
    </SettingsForm>
  );
}

const NEXT_STEPS: Record<TaskStatus, { status: TaskStatus; label: "markStarted" | "markDone" | "reopen" }[]> = {
  todo: [{ status: "in_progress", label: "markStarted" }, { status: "done", label: "markDone" }],
  in_progress: [{ status: "done", label: "markDone" }],
  done: [{ status: "todo", label: "reopen" }],
};

/** One big button per possible next step: made for a thumb. */
export function StatusButtons({ id, status }: { id: string; status: TaskStatus }) {
  const t = useTranslations("schedule");
  return (
    <div className="flex flex-wrap gap-2">
      {NEXT_STEPS[status].map((step) => (
        <SettingsForm key={step.status} action={() => setTaskStatus(id, step.status)} errors="schedule.errors" className="flex flex-col gap-1">
          {(pending) => (
            <Button type="submit" variant={step.status === "done" ? "default" : "outline"} disabled={pending} className="h-10 px-4">
              {t(step.label)}
            </Button>
          )}
        </SettingsForm>
      ))}
    </div>
  );
}

export function DeleteTaskForm({ id }: { id: string }) {
  const t = useTranslations("schedule");
  return (
    <SettingsForm action={() => deleteTask(id)} errors="schedule.errors" className="flex flex-col items-end gap-1">
      {(pending) => (
        <Button type="submit" variant="ghost" size="sm" disabled={pending}>
          {t("delete")}
        </Button>
      )}
    </SettingsForm>
  );
}
