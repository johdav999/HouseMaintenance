import { addDays } from "./calendar";
import { equipmentLocation } from "./upkeep";
import type { Alert, Task, Workspace } from "./workspace";

export const reviewLabels = {
  attention: "Review now",
  upcoming: "Monitor",
  unknown: "Not assessed",
  recorded: "No current flags",
} as const;
export type ReviewState = keyof typeof reviewLabels;
const order: Record<ReviewState, number> = { attention: 0, upcoming: 1, unknown: 2, recorded: 3 };

// Each item appears once, even when it has more than one reason for review.
// A snooze changes notification delivery, never the recorded due date.
export function reviewEquipment(workspace: Pick<Workspace, "assets" | "rooms" | "tasks" | "alerts">, propertyId: string, today: string) {
  const cutoff = addDays(today, 30);
  const tasks = new Map<string, Task[]>();
  const alerts = new Map<string, Alert[]>();
  for (const task of workspace.tasks) {
    if (task.propertyId !== propertyId || !task.assetId || task.status !== "open" || task.dueOn > cutoff) continue;
    const group = tasks.get(task.assetId) ?? [];
    group.push(task);
    tasks.set(task.assetId, group);
  }
  for (const alert of workspace.alerts) {
    if (alert.propertyId !== propertyId || !alert.assetId || alert.status !== "open") continue;
    const group = alerts.get(alert.assetId) ?? [];
    group.push(alert);
    alerts.set(alert.assetId, group);
  }
  const rooms = workspace.rooms.filter(room => room.propertyId === propertyId);
  return workspace.assets.filter(asset => asset.propertyId === propertyId && !asset.retiredOn).map(asset => {
    const condition = asset.condition ?? "unknown";
    const pending = tasks.get(asset.id) ?? [];
    const next = pending.sort((a, b) => a.dueOn.localeCompare(b.dueOn))[0];
    const open = alerts.get(asset.id) ?? [];
    const state: ReviewState = condition === "poor" || open.length || (next && next.dueOn <= today)
      ? "attention" : condition === "fair" || next ? "upcoming" : condition === "unknown" ? "unknown" : "recorded";
    const reasons = [condition === "unknown" ? "Condition not recorded" : "Recorded condition is " + condition];
    if (next) {
      const timing = next.dueOn < today ? "overdue since " + next.dueOn : next.dueOn === today ? "due today" : "due " + next.dueOn;
      const snooze = next.snoozedUntil && next.snoozedUntil > today ? ", reminder snoozed until " + next.snoozedUntil : "";
      reasons.push(next.title + " · " + timing + snooze);
      if (pending.length > 1) reasons.push((pending.length - 1) + " other open " + (pending.length === 2 ? "task" : "tasks") + " in this period");
    }
    if (open.length) reasons.push(open[0].title + " · " + open.length + " open " + (open.length === 1 ? "alert" : "alerts"));
    return { asset, location: equipmentLocation(asset, rooms), state, reasons, task: next, alert: open[0] };
  }).sort((a, b) => order[a.state] - order[b.state] ||
    (a.task?.dueOn ?? "z").localeCompare(b.task?.dueOn ?? "z") || a.asset.name.localeCompare(b.asset.name));
}
