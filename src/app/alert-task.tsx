import type { Alert } from "../domain/workspace";
import type { ViewProps } from "./workspace-controls";

export function AlertTask({ alert, view }: { alert: Alert; view: ViewProps }) {
  const { property, workspace, pending, submit, navigateSource } = view;
  const task = workspace.tasks.find(row => row.propertyId === property.id && row.alertId === alert.id);
  if (task) return <button type="button" className="text-button" onClick={() => navigateSource?.("Maintenance")}>
    {task.status === "completed" ? "Review completed · View history" : "View review task"}
  </button>;
  if (alert.status !== "open" || workspace.access?.role === "viewer") return null;
  return <button type="button" className="text-button" disabled={pending} onClick={() => void submit({
    type: "planAlert", propertyId: property.id, alertId: alert.id,
  }, "Review task added to Maintenance. The alert stays open until you dismiss it.")}>Add review task</button>;
}
