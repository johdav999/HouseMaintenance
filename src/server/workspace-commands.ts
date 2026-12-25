import { randomUUID } from "node:crypto";
import type { AssetDetails, Property, Quote, ReadingMetric, ScopedRecord, Workspace } from "../domain/workspace";
import { assessDiagnosis, evaluateReading, planAsset } from "./workspace-planning";
import { currentDate, dateField, numberField, object, optionalDate, optionalInteger, optionalText, plusMonths, requiredText, timestamp, WorkspaceError } from "./workspace-validation";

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

function approved(input: Record<string, unknown>) {
  if (input.approved !== true) throw new WorkspaceError("Explicit approval is required.");
}

function quoteDetails(input: Record<string, unknown>): Quote {
  return {
    id: randomUUID(), provider: requiredText(input, "provider"), scope: requiredText(input, "scope", 2000),
    amountMinor: numberField(input, "amountMinor", 0, 100_000_000_000),
    appointmentOn: dateField(input, "appointmentOn"),
  };
}

const readingRanges: Record<ReadingMetric, [number, number]> = {
  humidity: [0, 100], temperature: [-100, 150], waterFlow: [0, 10_000], energy: [0, 100_000],
};

export function applyWorkspaceCommand(workspace: Workspace, data: unknown) {
  const input = object(data);
  const type = requiredText(input, "type", 30);
  if (type === "addProperty") {
    workspace.properties.push({ id: randomUUID(), ...propertyDetails(input) });
    return;
  }
  const propertyId = requiredText(input, "propertyId");
  const property = workspace.properties.find((item) => item.id === propertyId);
  if (!property) throw new WorkspaceError("Property was not found.", 404);
  const now = new Date().toISOString();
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
        workspace.requests.some((item) => item.propertyId === propertyId && item.quotes.length))) {
        throw new WorkspaceError("Currency is fixed once costs or quotes are recorded.", 409);
      }
      Object.assign(property, updated);
      return;
    }
    case "addAsset": {
      const record = { ...base, ...assetDetails(input) };
      workspace.assets.push(record);
      planAsset(workspace, record, property.timeZone);
      return;
    }
    case "updateAsset": {
      if (!asset) throw new WorkspaceError("assetId is required.");
      if (asset.retiredOn) throw new WorkspaceError("This asset has been retired.", 409);
      Object.assign(asset, assetDetails(input));
      planAsset(workspace, asset, property.timeZone);
      return;
    }
    case "retireAsset": {
      if (!asset) throw new WorkspaceError("assetId is required.");
      if (asset.retiredOn) return;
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
      const completedOn = optionalDate(input, "completedOn") ?? today;
      if (completedOn > today) throw new WorkspaceError("Completion date cannot be in the future.");
      const notes = optionalText(input, "notes", 2000);
      task.status = "completed";
      task.completedOn = completedOn;
      workspace.history.push({ ...base, taskId: task.id, assetId: task.assetId, title: task.title, completedOn, notes });
      if (task.intervalMonths) {
        workspace.tasks.push({ ...task, id: randomUUID(), status: "open", completedOn: undefined,
          dueOn: plusMonths(completedOn, task.intervalMonths) });
      }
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
      workspace.expenses = workspace.expenses.filter((item) => item.id !== expense.id);
      return;
    }
    case "addDiagnosis":
      workspace.diagnoses.push(assessDiagnosis(propertyId, asset, requiredText(input, "symptoms", 4000)));
      return;
    case "addRequest":
      workspace.requests.push({ ...base, assetId, description: requiredText(input, "description", 2000),
        createdAt: now, status: "draft", quotes: [] });
      return;
    case "authorizeRequest": {
      approved(input);
      const request = scoped(workspace.requests, requiredText(input, "requestId"), propertyId);
      if (request.status !== "draft") throw new WorkspaceError("Only a draft request can be authorized.", 409);
      request.status = "authorized";
      request.authorizedAt = now;
      request.authorization = { approved: true, recordedAt: now };
      return;
    }
    case "addQuote": {
      const request = scoped(workspace.requests, requiredText(input, "requestId"), propertyId);
      if (request.status !== "authorized") throw new WorkspaceError("Authorize the request before recording quotes.", 409);
      const quote = quoteDetails(input);
      if (quote.appointmentOn < today) throw new WorkspaceError("Appointment date cannot be in the past.");
      request.quotes.push(quote);
      return;
    }
    case "approveQuote": {
      approved(input);
      const request = scoped(workspace.requests, requiredText(input, "requestId"), propertyId);
      if (request.status !== "authorized") throw new WorkspaceError("Only an authorized request can approve a quote.", 409);
      const quoteId = requiredText(input, "quoteId");
      const quote = request.quotes.find((item) => item.id === quoteId);
      if (!quote) throw new WorkspaceError("Quote was not found for this request.", 404);
      if (quote.appointmentOn < today) throw new WorkspaceError("This appointment date has passed.", 409);
      request.status = "approved";
      request.approvedQuoteId = quote.id;
      request.approvedAt = now;
      request.approval = { ...quote, approved: true, recordedAt: now };
      return;
    }
    case "completeRequest":
    case "cancelRequest": {
      const request = scoped(workspace.requests, requiredText(input, "requestId"), propertyId);
      if (request.status === "cancelled" || request.status === "completed" ||
        (type === "completeRequest" && request.status !== "approved")) {
        throw new WorkspaceError("Request cannot move to this status.", 409);
      }
      request.status = type === "completeRequest" ? "completed" : "cancelled";
      return;
    }
    case "addReading": {
      const metric = requiredText(input, "metric") as ReadingMetric;
      if (!Object.hasOwn(readingRanges, metric)) throw new WorkspaceError("Invalid reading metric.");
      const sensor = requiredText(input, "sensor");
      const recordedAt = timestamp(input, "recordedAt");
      if (Date.parse(recordedAt) > Date.parse(now) + 10 * 60_000) throw new WorkspaceError("Sensor timestamp is in the future.");
      const [min, max] = readingRanges[metric];
      const value = numberField(input, "value", min, max, false);
      const existing = workspace.readings.find((item) => item.propertyId === propertyId && item.assetId === assetId &&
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
    case "dismissAlert": {
      const alert = scoped(workspace.alerts, requiredText(input, "alertId"), propertyId);
      alert.status = "dismissed";
      return;
    }
    default:
      throw new WorkspaceError("Unknown workspace command.");
  }
}
