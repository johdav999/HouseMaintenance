import { randomUUID } from "node:crypto";
import type { Task, Workspace } from "../domain/workspace";
import { plusMonths } from "./workspace-validation";

export function finishTask(workspace: Workspace, task: Task, completedOn: string, notes?: string) {
  task.status = "completed";
  task.completedOn = completedOn;
  const entry = {
    id: randomUUID(), propertyId: task.propertyId, assetId: task.assetId,
    taskId: task.id, title: task.title, completedOn, notes,
  };
  workspace.history.push(entry);
  if (task.intervalMonths) {
    workspace.tasks.push({
      ...task, id: randomUUID(), status: "open", completedOn: undefined,
      snoozedUntil: undefined, appointmentOn: undefined,
      dueOn: plusMonths(completedOn, task.intervalMonths),
    });
  }
  return entry;
}
