import { randomUUID } from "node:crypto";
import type { Asset, Property, Workspace } from "../domain/workspace";
import type { UpkeepAssetFields } from "../domain/upkeep";
import { seasonalSuggestions } from "../domain/upkeep";
import { currentDate, dateField, optionalDate, optionalText, requiredText, WorkspaceError } from "./workspace-validation";

export function upkeepAssetFields(workspace: Workspace, input: Record<string, unknown>, property: Property, existing?: Asset): UpkeepAssetFields & { location?: string } {
  const roomId = input.roomId === undefined ? existing?.roomId : optionalText(input, "roomId");
  const room = workspace.rooms.find(item => item.id === roomId && item.propertyId === property.id);
  if (roomId && !room) throw new WorkspaceError("Room was not found for this property.", 404);
  const condition = input.condition === undefined ? existing?.condition : optionalText(input, "condition");
  if (condition && !["good", "fair", "poor", "unknown"].includes(condition)) throw new WorkspaceError("Invalid equipment condition.");
  // Keep the legacy location in step when it was just the room name. Preserve custom placement notes.
  const previous = existing?.roomId && workspace.rooms.find(item => item.id === existing.roomId && item.propertyId === property.id);
  const followsRoom = previous && room && existing?.location === previous.name &&
    (input.location === undefined || input.location === previous.name);
  return {
    roomId, condition: condition as UpkeepAssetFields["condition"],
    ...(followsRoom && room ? { location: room.name } : {}),
  };
}
function roomDetails(workspace: Workspace, input: Record<string, unknown>, propertyId: string, exceptId?: string) {
  const name = requiredText(input, "name", 100);
  const floor = requiredText(input, "floor", 80);
  const key = (part: string) => part.trim().normalize("NFC").toLowerCase();
  if (workspace.rooms.some(room => room.propertyId === propertyId && room.id !== exceptId &&
      key(room.floor) === key(floor) && key(room.name) === key(name))) {
    throw new WorkspaceError("A room with that name already exists on this floor.", 409);
  }
  return { name, floor };
}

export function applyUpkeepCommand(workspace: Workspace, input: Record<string, unknown>, property: Property): boolean {
  const type = input.type;
  if (!["addRoom", "updateRoom", "removeRoom", "placeAsset", "updateTaskPlan", "approveSuggestion", "dismissSuggestion"].includes(String(type))) return false;
  const propertyId = property.id;
  if (type === "addRoom") {
    workspace.rooms.push({ id: randomUUID(), propertyId, ...roomDetails(workspace, input, propertyId) });
  } else if (type === "placeAsset") {
    const asset = workspace.assets.find(item => item.id === requiredText(input, "assetId") && item.propertyId === propertyId);
    if (!asset || asset.retiredOn) throw new WorkspaceError("Choose active equipment on this property.", 404);
    Object.assign(asset, upkeepAssetFields(workspace, input, property, asset));
  } else if (type === "updateRoom" || type === "removeRoom") {
    const room = workspace.rooms.find(r => r.id === requiredText(input, "roomId") && r.propertyId === propertyId);
    if (!room) throw new WorkspaceError("Room was not found for this property.", 404);
    const contents = workspace.assets.filter(asset => asset.propertyId === propertyId && asset.roomId === room.id);
    if (type === "updateRoom") {
      const updated = roomDetails(workspace, input, propertyId, room.id);
      for (const asset of contents) {
        if (asset.location === room.name) asset.location = updated.name;
      }
      Object.assign(room, updated);
    } else {
      workspace.rooms = workspace.rooms.filter(item => item.id !== room.id);
      for (const asset of contents) asset.roomId = undefined;
    }
  } else if (type === "updateTaskPlan") {
    const task = workspace.tasks.find(t => t.id === requiredText(input, "taskId") && t.propertyId === propertyId);
    if (!task) throw new WorkspaceError("Task was not found for this property.", 404);
    if (task.status !== "open") throw new WorkspaceError("Only open tasks can be planned.", 409);
    if (input.assigneeId !== undefined) {
      const assigneeId = optionalText(input, "assigneeId");
      if (assigneeId && !workspace.access?.members.some(member => member.id === assigneeId)) {
        throw new WorkspaceError("Assignee was not found.", 404);
      }
      task.assigneeId = assigneeId;
    }
    if (input.dueOn !== undefined) task.dueOn = dateField(input, "dueOn");
    if (input.snoozedUntil !== undefined) task.snoozedUntil = optionalDate(input, "snoozedUntil");
    if (input.appointmentOn !== undefined) task.appointmentOn = optionalDate(input, "appointmentOn");
  } else {
    const key = requiredText(input, "key", 300);
    const dismissed = workspace.dismissedSuggestions.some(item => item.propertyId === propertyId && item.key === key);
    const approved = workspace.tasks.some(task => task.propertyId === propertyId && task.suggestionKey === key);
    if ((type === "dismissSuggestion" && dismissed) || (type === "approveSuggestion" && approved)) return true;
    if (approved || dismissed) throw new WorkspaceError("Someone has already reviewed this suggestion. Refresh the plan.", 409);
    const suggestions = seasonalSuggestions(propertyId, workspace.assets, currentDate(property.timeZone), "", workspace.history, workspace.tasks);
    const suggestion = suggestions.find(s => s.key === key);
    if (!suggestion) throw new WorkspaceError("Suggestion is no longer available.", 404);
    if (type === "dismissSuggestion") {
      workspace.dismissedSuggestions.push({ id: randomUUID(), propertyId, key });
    } else {
      workspace.tasks.push({
        id: randomUUID(), propertyId, title: suggestion.title, reason: suggestion.reason, dueOn: suggestion.dueOn,
        assetId: suggestion.assetId, status: "open", source: "manual", suggestionKey: key,
      });
    }
  }
  return true;
}
