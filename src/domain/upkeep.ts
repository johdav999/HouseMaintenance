export interface DismissedSuggestion { id: string; propertyId: string; key: string; }
export interface Room { id: string; propertyId: string; name: string; floor: string; }
export interface UpkeepTaskFields { assigneeId?: string; snoozedUntil?: string; appointmentOn?: string; suggestionKey?: string; }
export interface UpkeepAssetFields { roomId?: string; condition?: "good" | "fair" | "poor" | "unknown"; }
export function equipmentLocation(asset: { roomId?: string; location: string; propertyId: string }, rooms: Room[]) {
  const room = rooms.find(item => item.id === asset.roomId && item.propertyId === asset.propertyId);
  if (!room) return asset.location;
  return room.name === asset.location ? room.name : room.name + " · " + asset.location;
}

type Scoped = { propertyId: string; };
export type UpkeepCommand =
  | (Scoped & UpkeepAssetFields & { type: "placeAsset"; assetId: string; })
  | (Scoped & { type: "addRoom"; name: string; floor: string; })
  | (Scoped & { type: "updateRoom"; roomId: string; name: string; floor: string; })
  | (Scoped & { type: "removeRoom"; roomId: string; })
  | (Scoped & { type: "updateTaskPlan"; taskId: string; dueOn?: string; snoozedUntil?: string; appointmentOn?: string; assigneeId?: string; })
  | (Scoped & { type: "approveSuggestion"; key: string; })
  | (Scoped & { type: "dismissSuggestion"; key: string; });

export interface Suggestion { key: string; title: string; reason: string; dueOn: string; assetId?: string }
type PlanningAsset = { id: string; propertyId: string; name: string; category: string; retiredOn?: string; condition?: string };
type PlanningHistory = { propertyId: string; assetId?: string; completedOn: string };
type PlanningTask = { propertyId: string; assetId?: string; status: string; dueOn: string };

export function seasonalSuggestions(
  propertyId: string, assets: PlanningAsset[], today: string, weather: string,
  history: PlanningHistory[] = [], tasks: PlanningTask[] = [],
): Suggestion[] {
  const month = Number(today.slice(5, 7));
  const season = month <= 2 || month === 12 ? "winter" : month <= 5 ? "spring" : month <= 8 ? "summer" : "autumn";
  const day = Date.parse(`${today}T00:00:00Z`);
  const recent = new Date(day - 90 * 86400000).toISOString().slice(0, 10);
  const upcoming = new Date(day + 90 * 86400000).toISOString().slice(0, 10);
  // December and the following January/February form one review period.
  const seasonYear = Number(today.slice(0, 4)) + (month === 12 ? 1 : 0);
  const result: Suggestion[] = [];
  for (const asset of assets.filter(item => item.propertyId === propertyId && !item.retiredOn)) {
    if (history.some(item => item.propertyId === propertyId && item.assetId === asset.id && item.completedOn >= recent) ||
        tasks.some(item => item.propertyId === propertyId && item.assetId === asset.id && item.status === "open" && item.dueOn <= upcoming)) continue;
    const kind = `${asset.category} ${asset.name}`.toLowerCase();
    let focus = "";
    if (/gutter|drain|roof/.test(kind)) focus = season === "winter"
      ? "Review accessible signs of ice, leaks or blocked drainage. Use a professional where access is unsafe."
      : "Review accessible signs of drainage blockage or roof damage. Use a professional where access is unsafe.";
    else if (/ventil|filter|air condition|hvac/.test(kind)) focus = season === "summer"
      ? "Review cooling and ventilation performance and filter service dates using the manufacturer’s guidance."
      : "Review ventilation performance and filter service dates before seasonal heating demand.";
    else if (/heat|boiler|furnace/.test(kind)) focus = season === "summer"
      ? "Review service records and arrange qualified heating service ahead of the next heating season."
      : "Review heating performance and the recorded service interval. Arrange qualified service when needed.";
    else if (/water|pipe|plumb|sump/.test(kind)) focus = season === "winter"
      ? "Review freeze protection and visible moisture in accessible areas."
      : "Review accessible areas for visible moisture and signs of leakage.";
    if (!focus && asset.condition === "poor") focus = "Review the equipment record and arrange an assessment if needed.";
    if (!focus) continue;
    const dueOn = asset.condition === "poor" ? today : new Date(day + 14 * 86400000).toISOString().slice(0, 10);
    const condition = asset.condition === "poor" ? " Recorded condition is poor, so review promptly." : "";
    const weatherNote = weather.trim() ? ` Weather context: ${weather.trim().slice(0, 200)}` : "";
    result.push({ key: `${propertyId}:${seasonYear}:${season}:${asset.id}`, title: `Review ${asset.name}`,
      reason: `${season[0].toUpperCase() + season.slice(1)} review. ${focus}${condition}${weatherNote}`, dueOn, assetId: asset.id });
  }
  return result.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}
export function reminderStorageKey(account: string, propertyId: string, taskId: string, day: string) {
  return `housemaintenance:reminder:${encodeURIComponent(account)}:${encodeURIComponent(propertyId)}:${encodeURIComponent(taskId)}:${day}`;
}
export function reminderDue(task: { status: string; dueOn: string; snoozedUntil?: string;}, today: string) {
  return task.status === "open" && task.dueOn <= today && (!task.snoozedUntil || task.snoozedUntil <= today);
}
