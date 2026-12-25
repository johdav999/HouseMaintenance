import { randomUUID } from "node:crypto";
import {
  maximumSensorBatch, sensorMetrics, sensorObservation, sensorReadings, sensorValueDigits,
  type SensorConnection, type SensorPreview,
} from "../domain/sensors";
import type { Property, ReadingMetric, Workspace } from "../domain/workspace";
import { dateField, numberField, object, optionalText, requiredText, WorkspaceError } from "./workspace-validation";

export const sensorDigestKey = (sensorId: string) => `sensor_ingest_digest:${sensorId}`;

export function scopedSensor(workspace: Workspace, propertyId: string, sensorId: string) {
  const sensor = workspace.sensorConnections.find(item => item.id === sensorId && item.propertyId === propertyId);
  if (!sensor) throw new WorkspaceError("Sensor was not found for this property.", 404);
  return sensor;
}

export function sensorIngestionEnabled(workspace: Workspace, propertyId: string) {
  return workspace.sensorSettings.some(settings => settings.propertyId === propertyId && settings.enabled);
}

function parseRecordedAt(input: Record<string, unknown>, now: number) {
  const value = requiredText(input, "recordedAt", 40);
  const parts = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!parts) throw new WorkspaceError("recordedAt needs an ISO 8601 date, seconds and UTC offset.");
  dateField({ date: parts[1] }, "date");
  const time = Date.parse(value);
  if (!Number.isFinite(time) || time > now + 5 * 60_000 || time < -62_135_596_800_000) {
    throw new WorkspaceError("recordedAt is outside the accepted date range.");
  }
  return new Date(time).toISOString();
}

const conversions = {
  temperature: { "°F": (value: number) => (value - 32) * 5 / 9 },
  waterFlow: { "US gal/min": (value: number) => value * 3.785411784 },
  energy: { "Wh": (value: number) => value / 1000 },
  humidity: {},
} satisfies Record<ReadingMetric, Record<string, (value: number) => number>>;

function parseValue(input: Record<string, unknown>, metric: ReadingMetric) {
  const { unit, min, max } = sensorMetrics[metric];
  const sourceUnit = optionalText(input, "unit", 20) ?? unit;
  const value = input.value;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new WorkspaceError("value must be a finite JSON number.");
  const helpers: Record<string, (raw: number) => number> = conversions[metric];
  const convert = Object.hasOwn(helpers, sourceUnit) ? helpers[sourceUnit] : undefined;
  if (sourceUnit !== unit && !convert) throw new WorkspaceError(`Choose a supported unit for this metric (${unit}).`);
  const normalized = convert ? convert(value) : value;
  if (normalized < min || normalized > max) throw new WorkspaceError(`value must be between ${min} and ${max} ${unit}.`);
  return Number(normalized.toFixed(sensorValueDigits));
}

export function previewSensorBatch(workspace: Pick<Workspace, "readings">, sensor: SensorConnection, data: unknown, now = Date.now()): SensorPreview {
  if (!Array.isArray(data) || data.length === 0 || data.length > maximumSensorBatch) {
    throw new WorkspaceError(`Provide 1 to ${maximumSensorBatch} readings.`);
  }
  const known = new Map(sensorReadings(sensor, workspace.readings).map(row => [row.recordedAt, row.value]));
  const rows = data.map((item, index) => {
    try {
      const input = object(item);
      if (Object.keys(input).some(key => !["recordedAt", "value", "unit"].includes(key))) {
        throw new WorkspaceError("Use only recordedAt, value and optional unit.");
      }
      const recordedAt = parseRecordedAt(input, now);
      const value = parseValue(input, sensor.metric);
      const duplicate = known.has(recordedAt);
      if (duplicate && known.get(recordedAt) !== value) {
        throw new WorkspaceError("A different value already uses this timestamp.", 409);
      }
      known.set(recordedAt, value);
      return { recordedAt, value, duplicate };
    } catch (error) {
      if (error instanceof WorkspaceError) throw new WorkspaceError(`Reading ${index + 1}. ${error.message}`, error.status);
      throw error;
    }
  });
  const duplicates = rows.filter(row => row.duplicate).length;
  return { rows, duplicates, added: rows.length - duplicates };
}

export function recordSensorBatch(workspace: Workspace, property: Property, sensor: SensorConnection, data: unknown, now = Date.now()) {
  const batch = previewSensorBatch(workspace, sensor, data, now);
  if (!batch.added) return batch;
  const added = batch.rows.filter(row => !row.duplicate).map(({ recordedAt, value }) => ({
    propertyId: property.id, id: randomUUID(), sensorId: sensor.id, metric: sensor.metric,
    assetId: sensor.assetId, sensor: sensor.name, recordedAt, value,
  }));
  workspace.readings.push(...added);
  const readings = sensorReadings(sensor, workspace.readings);

  const observation = sensorObservation(sensor, readings, property.timeZone, now);
  if (!observation || !added.some(row => observation.episodeReadingIds.has(row.id)) ||
    workspace.alerts.some(alert => alert.propertyId === property.id && alert.sensorId === sensor.id &&
      alert.readingIds.some(id => observation.episodeReadingIds.has(id)))) return batch;
  const { title, explanation, recommendation, readingIds } = observation;
  workspace.alerts.push({ id: randomUUID(), propertyId: property.id, assetId: sensor.assetId, sensorId: sensor.id,
    sensor: sensor.name, metric: sensor.metric, title, explanation, recommendation, readingIds,
    createdAt: new Date(now).toISOString(), status: "open" });
  return batch;
}

function sensorDetails(workspace: Workspace, property: Property, input: Record<string, unknown>, previous?: SensorConnection) {
  const name = requiredText(input, "name", 100);
  const assetId = optionalText(input, "assetId");
  if (assetId && !workspace.assets.some(asset => asset.id === assetId && asset.propertyId === property.id &&
    (!asset.retiredOn || asset.id === previous?.assetId))) {
    throw new WorkspaceError("Equipment was not found for this property.", 404);
  }
  const expectedIntervalMinutes = numberField(input, "expectedIntervalMinutes", 1, 1440);
  return { name, assetId, expectedIntervalMinutes };
}

export function applySensorCommand(workspace: Workspace, input: Record<string, unknown>, property: Property): boolean {
  switch (input.type) {
    case "setSensorIngestion": {
      if (typeof input.enabled !== "boolean") throw new WorkspaceError("enabled must be true or false.");
      const existing = workspace.sensorSettings.find(settings => settings.propertyId === property.id);
      const details = { enabled: input.enabled, updatedAt: new Date().toISOString() };
      if (existing) Object.assign(existing, details);
      else workspace.sensorSettings.push({ id: randomUUID(), propertyId: property.id, ...details });
      return true;
    }
    case "createSensor": {
      const metric = requiredText(input, "metric") as ReadingMetric;
      if (!Object.hasOwn(sensorMetrics, metric)) throw new WorkspaceError("Choose a supported sensor metric.");
      const details = sensorDetails(workspace, property, input);
      workspace.sensorConnections.push({ id: randomUUID(), propertyId: property.id, createdAt: new Date().toISOString(),
        state: "active", metric, ...details });
      return true;
    }
    case "updateSensor": {
      const sensor = scopedSensor(workspace, property.id, requiredText(input, "sensorId"));
      if (input.state !== "active" && input.state !== "paused") throw new WorkspaceError("Choose an active or paused sensor.");
      const details = sensorDetails(workspace, property, input, sensor);
      if (details.expectedIntervalMinutes !== sensor.expectedIntervalMinutes && sensor.metric === "energy" &&
        workspace.readings.some(row => row.sensorId === sensor.id && row.propertyId === property.id)) {
        throw new WorkspaceError("Create a separate energy sensor for a new measurement interval.", 409);
      }
      Object.assign(sensor, details, { state: input.state });
      return true;
    }
    case "importSensorReadings": {
      const sensor = scopedSensor(workspace, property.id, requiredText(input, "sensorId"));
      recordSensorBatch(workspace, property, sensor, input.readings);
      return true;
    }
    default:
      return false;
  }
}
