import { z } from "zod";

export const TASK_STATUSES = ["todo", "in_progress", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

const blankToNull = <T extends z.ZodType>(schema: T) => z.union([z.literal("").transform(() => null), z.null(), schema]);

export const taskSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    notes: blankToNull(z.string().trim().max(5000)),
    status: z.enum(TASK_STATUSES),
    startOn: blankToNull(z.iso.date()),
    dueOn: blankToNull(z.iso.date()),
    assigneeUserId: blankToNull(z.uuid()),
    assigneeContactId: blankToNull(z.uuid()),
  })
  .refine((t) => !t.startOn || !t.dueOn || t.dueOn >= t.startOn, { path: ["dueOn"] })
  .refine((t) => !t.assigneeUserId || !t.assigneeContactId, { path: ["assigneeContactId"] });

export type TaskInput = z.input<typeof taskSchema>;
