import type { Workspace } from "../domain/workspace";
import { currentDate, plusMonths } from "./workspace-validation";

export function emptyWorkspace(): Workspace {
  return { properties: [], assets: [], tasks: [], history: [], expenses: [], diagnoses: [], requests: [],
    readings: [], alerts: [], forecast: [], rooms: [], dismissedSuggestions: [], contractors: [],
    conversations: [], documentApplications: [], financeSettings: [], financeBudgets: [], financeProjects: [],
    sensorSettings: [], sensorConnections: [] };
}

export function demoWorkspace(): Workspace {
  const workspace = emptyWorkspace();
  const propertyId = "demo-home";
  const timeZone = "Europe/Stockholm";
  const today = currentDate(timeZone);
  const scope = { propertyId };
  workspace.properties.push({ id: propertyId, name: "Birchwood House", location: "Stockholm, Sweden", timeZone, currency: "SEK" });
  workspace.rooms.push(
    { ...scope, id: "demo-utility", name: "Utility room", floor: "Ground floor" },
    { ...scope, id: "demo-laundry", name: "Laundry room", floor: "Ground floor" },
    { ...scope, id: "demo-attic", name: "Attic", floor: "Upper floor" },
    { ...scope, id: "demo-roof", name: "Roofline", floor: "Exterior" },
  );
  workspace.assets.push(
    { ...scope, id: "demo-heat-pump", name: "Air-source heat pump", category: "Heating", location: "Utility room",
      roomId: "demo-utility", condition: "good",
      manufacturer: "Demo Climate", model: "HP-08", installedOn: plusMonths(today, -72), warrantyExpiresOn: plusMonths(today, 3),
      serviceIntervalMonths: 12, serviceCostMinor: 240_000, replacementCostMinor: 12_500_000, lifespanYears: 13 },
    { ...scope, id: "demo-gutters", name: "Roof gutters", category: "Exterior", location: "Roofline",
      roomId: "demo-roof", condition: "fair",
      installedOn: plusMonths(today, -210), serviceIntervalMonths: 6, serviceCostMinor: 135_000,
      replacementCostMinor: 2_500_000, lifespanYears: 20 },
    { ...scope, id: "demo-water-heater", name: "Water heater", category: "Plumbing", location: "Laundry room",
      roomId: "demo-laundry", condition: "good",
      manufacturer: "Demo Water", model: "WH-200", installedOn: plusMonths(today, -120),
      serviceIntervalMonths: 12, serviceCostMinor: 150_000, replacementCostMinor: 2_400_000, lifespanYears: 13 },
    { ...scope, id: "demo-ventilation", name: "Ventilation unit", category: "Ventilation", location: "Attic",
      roomId: "demo-attic", condition: "good",
      model: "Demo V-4", installedOn: plusMonths(today, -35), serviceIntervalMonths: 6, serviceCostMinor: 85_000,
      replacementCostMinor: 4_800_000, lifespanYears: 15 },
    { ...scope, id: "demo-roof-cover", name: "Pitched roof", category: "Roof", location: "Roofline",
      roomId: "demo-roof", condition: "unknown" },
  );
  workspace.tasks.push(
    { ...scope, id: "demo-service", assetId: "demo-heat-pump", title: "Service the heat pump", dueOn: today,
      reason: "Annual service interval recorded in the sample equipment documentation.", intervalMonths: 12, status: "open", source: "service" },
    { ...scope, id: "demo-gutter-task", assetId: "demo-gutters", title: "Arrange a gutter inspection",
      dueOn: plusMonths(today, 1), reason: "Seasonal debris check before heavier rainfall.", intervalMonths: 6, status: "open", source: "service" },
    { ...scope, id: "demo-warranty", assetId: "demo-heat-pump", title: "Review heat pump warranty",
      dueOn: plusMonths(today, 3), reason: "Review coverage before the recorded expiration date.", status: "open", source: "warranty" },
    { ...scope, id: "demo-ventilation-task", assetId: "demo-ventilation", title: "Inspect ventilation filters",
      dueOn: plusMonths(today, -1), completedOn: plusMonths(today, -1), reason: "Recorded hygiene inspection.",
      intervalMonths: 6, status: "completed", source: "service" },
    { ...scope, id: "demo-ventilation-next", assetId: "demo-ventilation", title: "Inspect ventilation filters",
      dueOn: plusMonths(today, 5), reason: "Six-month cycle since the recorded inspection.",
      intervalMonths: 6, status: "open", source: "service" },
    { ...scope, id: "demo-water-service", assetId: "demo-water-heater", title: "Schedule water heater service",
      dueOn: plusMonths(today, 2), reason: "Annual upkeep interval.",
      intervalMonths: 12, status: "open", source: "service" },
  );
  workspace.history.push({ ...scope, id: "demo-history", assetId: "demo-ventilation", taskId: "demo-ventilation-task",
    title: "Inspect ventilation filters", completedOn: plusMonths(today, -1), notes: "Filters replaced during the routine visit." });
  workspace.expenses.push(
    { ...scope, id: "demo-expense-1", assetId: "demo-ventilation", description: "Ventilation filters", category: "Maintenance",
      amountMinor: 85_000, date: today, currency: "SEK" },
    { ...scope, id: "demo-expense-2", assetId: "demo-gutters", description: "Gutter cleaning", category: "Maintenance",
      amountMinor: 135_000, date: plusMonths(today, -1), currency: "SEK" },
  );
  return workspace;
}
