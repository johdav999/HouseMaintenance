import type { Reading, ReadingMetric, ScopedRecord } from "./workspace";

export const sensorTokenPrefix = "hm_sensor_";
export const maximumSensorBatch = 250;
export const sensorValueDigits = 9;

export const sensorMetrics = {
  humidity: { label: "Humidity", unit: "%", min: 0, max: 100 },
  temperature: { label: "Temperature", unit: "°C", min: -100, max: 150 },
  waterFlow: { label: "Water flow", unit: "L/min", min: 0, max: 10_000 },
  energy: { label: "Energy per interval", unit: "kWh", min: 0, max: 100_000 },
} as const satisfies Record<ReadingMetric, { label: string; unit: string; min: number; max: number }>;

export interface SensorSettings extends ScopedRecord {
  enabled: boolean;
  updatedAt: string;
}

export interface SensorConnection extends ScopedRecord {
  name: string;
  metric: ReadingMetric;
  assetId?: string;
  state: "active" | "paused";
  expectedIntervalMinutes: number;
  createdAt: string;
}

export interface SensorSample {
  value: number;
  recordedAt: string;
  unit?: string;
}

export interface SensorPreview {
  rows: (Pick<SensorSample, "value" | "recordedAt"> & { duplicate: boolean })[];
  added: number;
  duplicates: number;
}

type PropertyCommand = { propertyId: string };
type SensorDetails = Pick<SensorConnection, "name" | "assetId" | "expectedIntervalMinutes">;

export type SensorCommand =
  | ({ type: "setSensorIngestion"; enabled: boolean } & PropertyCommand)
  | ({ type: "createSensor"; metric: ReadingMetric } & PropertyCommand & SensorDetails)
  | ({ type: "updateSensor"; sensorId: string; state: SensorConnection["state"] } & PropertyCommand & SensorDetails)
  | ({ type: "importSensorReadings"; sensorId: string; readings: SensorSample[] } & PropertyCommand);

const minute = 60_000;
const day = 24 * 60 * minute;

export function sensorReadings(sensor: SensorConnection, readings: Reading[]) {
  return readings.filter(row => row.sensorId === sensor.id && row.propertyId === sensor.propertyId && row.metric === sensor.metric)
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function sensorBaseline(sensor: SensorConnection, readings: Reading[], timeZone: string) {
  const latest = readings.at(-1);
  const end = latest ? Date.parse(latest.recordedAt) - Math.max(12 * 60, sensor.expectedIntervalMinutes * 4) * minute : 0;
  const formatter = new Intl.DateTimeFormat("en-CA", { dateStyle: "short", timeZone });
  const buckets = new Map<string, number[]>();
  let samples = 0;
  for (const reading of readings) {
    const time = Date.parse(reading.recordedAt);
    if (time < end - 28 * day || time > end) continue;
    const date = formatter.format(time);
    const values = buckets.get(date) ?? [];
    values.push(reading.value);
    buckets.set(date, values);
    samples++;
  }
  const dailyMedians = Array.from(buckets.values(), median);
  const ready = samples >= 8 && buckets.size >= 3;
  const center = ready ? median(dailyMedians) : undefined;
  return {
    samples, days: buckets.size, center,
    deviation: center === undefined ? undefined : median(dailyMedians.map(value => Math.abs(value - center))),
  };
}

export function sensorFreshness(sensor: SensorConnection, latest: Reading | undefined, asOf = Date.now()) {
  if (!latest) return "Awaiting readings";
  return asOf - Date.parse(latest.recordedAt) <= Math.max(60, sensor.expectedIntervalMinutes * 3) * minute
    ? "Reporting" : "Readings delayed";
}

function observedRun(readings: Reading[], cadence: number, predicate: (row: Reading) => boolean) {
  const recent: Reading[] = [];
  for (let index = readings.length - 1; index >= 0; index--) {
    const row = readings[index];
    const time = Date.parse(row.recordedAt);
    if (!predicate(row) ||
      (recent.length && Date.parse(recent.at(-1)!.recordedAt) - time > cadence * 2 * minute)) break;
    recent.push(row);
  }
  return recent.reverse();
}

function meetsThreshold(value: number, limit: number) {
  return Number(value.toFixed(sensorValueDigits)) >= Number(limit.toFixed(sensorValueDigits));
}

export function sensorObservation(sensor: SensorConnection, readings: Reading[], timeZone: string, asOf: number) {
  const latest = readings.at(-1);
  if (!latest || sensorFreshness(sensor, latest, asOf) !== "Reporting") return undefined;
  const baseline = sensorBaseline(sensor, readings, timeZone);
  if (baseline.center === undefined || baseline.deviation === undefined) return undefined;
  const typical = baseline.center;
  const variability = 3 * baseline.deviation;
  const cadence = sensor.expectedIntervalMinutes;
  const format = (value: number) => `${Number(value.toFixed(2))} ${sensorMetrics[sensor.metric].unit}`;
  const reference = `The property baseline was ${format(typical)} across ${baseline.samples} readings on ${baseline.days} days.`;
  let run: Reading[];
  let duration: number;
  let title: string;
  let recommendation: string;
  switch (sensor.metric) {
    case "waterFlow":
      if (cadence > 15) return undefined;
      run = observedRun(readings, cadence, row => meetsThreshold(row.value, Math.max(0.2, typical * 1.5)));
      duration = 30;
      title = "Sustained water flow";
      recommendation = "Check whether a fixture or appliance is using water. Inspect accessible areas for signs of a leak if the flow is unexpected.";
      break;
    case "humidity":
      run = observedRun(readings, cadence, row => meetsThreshold(row.value, Math.max(65, typical + Math.max(8, variability))));
      duration = 120;
      title = "Humidity above the property's baseline";
      recommendation = "Inspect the area for condensation or moisture and check whether recent activity or ventilation explains the increase.";
      break;
    case "energy":
      run = observedRun(readings, cadence, row => meetsThreshold(row.value, typical + Math.max(0.05, typical * 0.3, variability)));
      duration = cadence * 1.5;
      title = "Energy use above the property's baseline";
      recommendation = "Compare recent equipment use or settings with earlier periods. If use stays high, review its service history.";
      break;
    case "temperature": {
      const direction = latest.value >= typical ? 1 : -1;
      run = observedRun(readings, cadence, row => meetsThreshold((row.value - typical) * direction, Math.max(4, variability)));
      duration = Math.max(30, cadence * 1.5);
      title = direction > 0 ? "Temperature above the property's baseline" : "Temperature below the property's baseline";
      recommendation = "Compare the reading with recent weather, heating settings and conditions in the monitored area.";
      break;
    }
  }
  if (run.length < 3) return undefined;
  const elapsed = (Date.parse(latest.recordedAt) - Date.parse(run[0].recordedAt)) / minute;
  if (elapsed < duration) return undefined;
  const first = run[0];
  const middle = run[Math.floor(run.length / 2)];
  const evidence = [first, middle, latest];
  return {
    title, recommendation, episodeReadingIds: new Set(run.map(row => row.id)),
    readingIds: evidence.map(row => row.id),
    explanation: `${sensor.name} recorded ${run.length} consecutive readings over ${Number(elapsed.toFixed(2))} minutes, with a median of ${format(median(run.map(row => row.value)))}. ${reference}`,
  };
}
