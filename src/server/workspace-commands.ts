import { randomUUID } from "node:crypto";
import type { AssetDetails, Property, ReadingMetric, ScopedRecord, Workspace } from "../domain/workspace";
import { applyUpkeepCommand, upkeepAssetFields } from "./upkeep";
import { applyIntelligenceCommand } from "./intelligence";
import { applyServiceCommand } from "./service";
import { applyFinanceCommand } from "./finance";
import { applySensorCommand } from "./sensors";
import { finishTask } from "./workspace-completion";
import { assessDiagnosis, evaluateReading, planAsset } from "./workspace-planning";
import { currentDate, dateField, numberField, object, optionalDate, optionalInteger, optionalText, requiredText, timestamp, WorkspaceError } from "./workspace-validation";

function scoped<T extends ScopedRecord>(records: T[], id: string, propertyId: string): T {
  const match = records.find((item) => item.id === id && item.propertyId === propertyId);
  if (!match) throw new WorkspaceError("Record was not found for this property.", 404);
  return match;
}

function propertyDetails(input: Record<string, unknown>): Omit<Property, "id"> {
  const currency = requiredText(input, "currency", 3).toUpperCase();
  const timeZone = requiredText(input, "timeZone", 100);
  if (!Intl.supportedValuesOf("currency").includes(currency)) {
    throw new WorkspaceError("Choose a supported ISO 4217 currency.");
  }
  try {
    new Intl.DateTimeFormat("en", { timeZone });
  } catch {
    throw new WorkspaceError("Choose a valid IANA time zone.");
  }
  return { name: requiredText(input, "name"), location: requiredText(input, "location"), currency, timeZone };
}

function assetDetails(input: Record<string, unknown>): AssetDetails {
  const installedOn = optionalDate(input, "installedOn");
  const warrantyExpiresOn = optionalDate(input, "warrantyExpiresOn");
  if (installedOn && warrantyExpiresOn && installedOn > warrantyExpiresOn) {
    throw new WorkspaceError("Warranty expiration precedes installation.");
  }
  return {
    name: requiredText(input, "name"), category: requiredText(input, "category"),
    location: requiredText(input, "location"), manufacturer: optionalText(input, "manufacturer"),
    model: optionalText(input, "model"), serialNumber: optionalText(input, "serialNumber"),
    installedOn, warrantyExpiresOn,
    serviceIntervalMonths: optionalInteger(input, "serviceIntervalMonths", 1, 120),
    serviceCostMinor: optionalInteger(input, "serviceCostMinor", 0, 100_000_000_000),
    replacementCostMinor: optionalInteger(input, "replacementCostMinor", 0, 100_000_000_000),
    lifespanYears: optionalInteger(input, "lifespanYears", 1, 200),
  };
}

const readingRanges: Record<ReadingMetric, [number, number]> = {
  humidity: [0, 100], temperature: [-100, 150], waterFlow: [0, 10_000], energy: [0, 100_000],
};

export function applyWorkspaceCommand(workspace: Workspace, data: unknown) {
  const input = object(data);
  const type = requiredText(input, "type", 30);
  if (input.type !== type) throw new WorkspaceError("Invalid command name.");
  if (type === "addProperty") {
    workspace.properties.push({ id: randomUUID(), ...propertyDetails(input) });
    return;
  }
  const propertyId = requiredText(input, "propertyId");
  const property = workspace.properties.find((item) => item.id === propertyId);
  if (!property) throw new WorkspaceError("Property was not found.", 404);
  if (applyUpkeepCommand(workspace, input, property) || applyIntelligenceCommand(workspace, input, property) ||
    applyServiceCommand(workspace, input, property) || applyFinanceCommand(workspace, input, property) ||
    applySensorCommand(workspace, input, property)) return;
  const today = currentDate(property.timeZone);
  const assetId = optionalText(input, "assetId");
  const asset = assetId ? scoped(workspace.assets, assetId, propertyId) : undefined;
  const base = { propertyId, id: randomUUID() };

  switch (type) {
    case "updateProperty": {
      const updated = propertyDetails(input);
      if (updated.currency !== property.currency && (workspace.expenses.some((item) => item.propertyId === propertyId) ||
        workspace.assets.some((item) => item.propertyId === propertyId &&
          (item.serviceCostMinor !== undefined || item.replacementCostMinor !== undefined)) ||
        [workspace.financeSettings, workspace.financeBudgets, workspace.financeProjects].some(records =>
          records.some(record => record.propertyId === propertyId)) ||
        workspace.requests.some((item) => item.propertyId === propertyId && item.quotes.length))) {
        throw new WorkspaceError("Currency is fixed once costs, quotes or financial plans are recorded.", 409);
      }
      Object.assign(property, updated);
      return;
    }
    case "addAsset": {
      const record = { ...base, ...assetDetails(input), ...upkeepAssetFields(workspace, input, property) };
      workspace.assets.push(record);
      planAsset(workspace, record, property.timeZone);
      return;
    }
    case "updateAsset": {
      if (!asset) throw new WorkspaceError("assetId is required.");
      if (asset.retiredOn) throw new WorkspaceError("This asset has been retired.", 409);
      const previous = { ...asset };
      Object.assign(asset, assetDetails(input), upkeepAssetFields(workspace, input, property, asset));
      planAsset(workspace, asset, property.timeZone, previous);
      if (workspace.requests.some(request => request.assetId === asset.id && request.taskId &&
        !["completed", "cancelled"].includes(request.status) && !workspace.tasks.some(task => task.id === request.taskId))) {
        throw new WorkspaceError("Close the service request before removing its linked maintenance schedule.", 409);
      }
      return;
    }
    case "retireAsset": {
      if (!asset) throw new WorkspaceError("assetId is required.");
      if (asset.retiredOn) return;
      if (workspace.requests.some(item => item.assetId === asset.id && !["completed", "cancelled"].includes(item.status))) {
        throw new WorkspaceError("Close active service requests before retiring equipment.", 409);
      }
      const retiredOn = optionalDate(input, "retiredOn") ?? today;
      if (retiredOn > today || (asset.installedOn && retiredOn < asset.installedOn)) {
        throw new WorkspaceError("Invalid asset retirement date.");
      }
      asset.retiredOn = retiredOn;
      workspace.tasks = workspace.tasks.filter((item) => item.assetId !== asset.id || item.status === "completed");
      return;
    }
    case "addTask": {
      if (asset?.retiredOn) throw new WorkspaceError("This asset has been retired.", 409);
      workspace.tasks.push({ ...base, assetId, title: requiredText(input, "title"), reason: requiredText(input, "reason", 2000),
        dueOn: dateField(input, "dueOn"), status: "open", intervalMonths: optionalInteger(input, "intervalMonths", 1, 120), source: "manual" });
      return;
    }
    case "completeTask": {
      const task = scoped(workspace.tasks, requiredText(input, "taskId"), propertyId);
      if (task.status === "completed") return;
      if (workspace.requests.some(item => item.taskId === task.id && !["completed", "cancelled"].includes(item.status))) {
        throw new WorkspaceError("Finish or cancel the linked request in Service first.", 409);
      }
      const completedOn = optionalDate(input, "completedOn") ?? today;
      if (completedOn > today) throw new WorkspaceError("Completion date cannot be in the future.");
      const notes = optionalText(input, "notes", 2000);
      finishTask(workspace, task, completedOn, notes);
      return;
    }
    case "addExpense": {
      workspace.expenses.push({ ...base, assetId, description: requiredText(input, "description", 500),
        amountMinor: numberField(input, "amountMinor", 0, 100_000_000_000), date: dateField(input, "date"),
        category: optionalText(input, "category"), currency: property.currency });
      return;
    }
    case "removeExpense": {
      const expense = scoped(workspace.expenses, requiredText(input, "expenseId"), propertyId);
      if (expense.serviceRequestId) throw new WorkspaceError("This expense is linked to completed service.", 409);
      workspace.expenses = workspace.expenses.filter((item) => item.id !== expense.id);
      for (const project of workspace.financeProjects) {
        if (project.propertyId === propertyId) project.expenseIds = project.expenseIds.filter(id => id !== expense.id);
      }
      // Once the owner removes a mistaken invoice expense, the original document
      // should be reviewable again. Keep the other reviews for that file.
      workspace.documentApplications = workspace.documentApplications.filter(item =>
        item.propertyId !== propertyId || item.kind !== "expense" || item.recordId !== expense.id);
      return;
    }
    case "addDiagnosis":
      workspace.diagnoses.push(assessDiagnosis(propertyId, asset, requiredText(input, "symptoms", 4000)));
      return;
    case "addReading": {
      const metric = requiredText(input, "metric") as ReadingMetric;
      if (!Object.hasOwn(readingRanges, metric)) throw new WorkspaceError("Invalid reading metric.");
      const sensor = requiredText(input, "sensor");
      const recordedAt = timestamp(input, "recordedAt");
      if (Date.parse(recordedAt) > Date.now() + 10 * 60_000) throw new WorkspaceError("Sensor timestamp is in the future.");
      const [min, max] = readingRanges[metric];
      const value = numberField(input, "value", min, max, false);
      const existing = workspace.readings.find((item) => !item.sensorId && item.propertyId === propertyId && item.assetId === assetId &&
        item.sensor === sensor && item.metric === metric && item.recordedAt === recordedAt);
      if (existing) {
        if (existing.value !== value) throw new WorkspaceError("A different reading already exists for this timestamp.", 409);
        return;
      }
      const reading = { ...base, assetId, sensor, metric, value, recordedAt };
      workspace.readings.push(reading);
      const alert = evaluateReading(workspace, reading);
      if (alert) workspace.alerts.push(alert);
      return;
    }
    case "planAlert": {
      const alert = scoped(workspace.alerts, requiredText(input, "alertId"), propertyId);
      if (workspace.tasks.some(task => task.propertyId === propertyId && task.alertId === alert.id)) return;
      if (alert.status !== "open") throw new WorkspaceError("This alert has already been dismissed.", 409);
      const equipment = workspace.assets.find(item => item.id === alert.assetId && item.propertyId === propertyId);
      workspace.tasks.push({
        ...base, alertId: alert.id, assetId: equipment?.retiredOn ? undefined : equipment?.id,
        title: "Review " + alert.sensor, reason: [alert.title, alert.explanation, alert.recommendation].join(" · "),
        status: "open", dueOn: today, source: "manual",
      });
      return;
    }
    case "dismissAlert": {
      const alert = scoped(workspace.alerts, requiredText(input, "alertId"), propertyId);
      alert.status = "dismissed";
      return;
    }
    default:
      throw new WorkspaceError("Unknown workspace command.");
  }
}
