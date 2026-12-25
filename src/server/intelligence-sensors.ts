import type { AssistantAnswer, AssistantSource } from "../domain/intelligence";
import { sensorBaseline, sensorFreshness, sensorMetrics, type SensorConnection } from "../domain/sensors";
import type { Alert, Property, Reading, ReadingMetric, Workspace } from "../domain/workspace";

const metricTerms: Record<ReadingMetric, RegExp> = {
  humidity: /\b(?:humidity|humid|relative humidity|luftfuktighet)\b/i,
  temperature: /\b(?:temp(?:erature)?|thermometer|temperatur)\b/i,
  waterFlow: /\b(?:water\s*(?:flow|use|usage|meter)|waterflow|vattenflöde)\b/i,
  energy: /\b(?:energy|electricity use|kwh|power meter|energianvändning)\b/i,
};

const evidenceWords = /\b(?:readings?|trends?|baselines?|anomal(?:y|ies)|alerts?|telemetry|reporting)\b/i;

function requestedMetrics(question: string) {
  return (Object.keys(metricTerms) as ReadingMetric[]).filter(metric => metricTerms[metric].test(question));
}

export function isSensorQuestion(question: string) {
  if (/\b(?:manuals?|handbook|warrant(?:y|ies))\b/i.test(question)) return false;
  if (/\b(?:installation|invoice|payments?|budget|spent|paid|bills?|costs?|maintenance|service history|model|manufacturer|serial|brand|not working|not heating|not cooling|repair|troubleshoot)\b/i.test(question) &&
      !evidenceWords.test(question)) return false;
  return /\b(?:sensors?|smart[ -]home|humidity|luftfuktighet)\b/i.test(question) || evidenceWords.test(question) ||
    requestedMetrics(question).length > 0;
}

export function isSensorSource(source: AssistantSource) {
  return source.id.startsWith("sensor:") || source.id.startsWith("sensor-");
}

interface Stream {
  label: string;
  metric: ReadingMetric;
  assetId?: string;
  connection?: SensorConnection;
  readings: Reading[];
  alerts: Alert[];
}

function streamsFor(workspace: Workspace, property: Property) {
  const streams = new Map<string, Stream>();
  for (const connection of workspace.sensorConnections) {
    if (connection.propertyId !== property.id) continue;
    streams.set(`sensor:${connection.id}`, { label: connection.name, metric: connection.metric,
      assetId: connection.assetId, connection, readings: [], alerts: [] });
  }
  function streamFor(record: Alert | Reading) {
    if (record.propertyId !== property.id) return undefined;
    if (record.sensorId) {
      const stream = streams.get(`sensor:${record.sensorId}`);
      return stream?.metric === record.metric ? stream : undefined;
    }
    const key = `sensor-manual:${JSON.stringify([record.sensor, record.assetId ?? "", record.metric])}`;
    if (!streams.has(key)) streams.set(key, { label: record.sensor, metric: record.metric,
      assetId: record.assetId, readings: [], alerts: [] });
    return streams.get(key);
  }
  for (const reading of workspace.readings) streamFor(reading)?.readings.push(reading);
  for (const alert of workspace.alerts) streamFor(alert)?.alerts.push(alert);
  for (const stream of streams.values()) {
    stream.readings.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
    stream.alerts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  return [...streams];
}

function phrase(text: string) {
  return ` ${text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
}

const genericNames = new Set(["sensor", "reading", "meter", "monitor", "room", "humidity", "temperature", "temp", "energy", "water", "flow"]);

function nameMatches(candidates: [string, Stream][], question: string) {
  const query = phrase(question);
  const exact = candidates.filter(([, stream]) => query.includes(phrase(stream.label)));
  if (exact.length) return exact;
  const words = new Set(query.split(" "));
  return candidates.filter(([, stream]) => phrase(stream.label).split(" ").some(word =>
    word.length >= 3 && !genericNames.has(word) && words.has(word)));
}

function readingWindow(question: string) {
  const amounts: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const match = /\b(?:past|last|previous)\s+(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(hour|day|week|month)s?\b/i.exec(question);
  const units = { hour: [1, "hour"], day: [24, "day"], week: [168, "week"], month: [720, "30-day period"] } as const;
  if (match) {
    const value = amounts[match[1].toLowerCase()] ?? Number(match[1]);
    if (value) {
      const [hours, label] = units[match[2].toLowerCase() as keyof typeof units];
      return { milliseconds: value * hours * 3_600_000, label: `${value} ${label}${value === 1 ? "" : "s"}` };
    }
  }
  if (/\b(?:last|past) week\b/i.test(question)) return { milliseconds: 7 * 86_400_000, label: "7 days" };
  if (/\b(?:last|past) month\b/i.test(question)) return { milliseconds: 30 * 86_400_000, label: "30 days" };
  if (/\b(?:last|past) day\b/i.test(question)) return { milliseconds: 86_400_000, label: "24 hours" };
  return undefined;
}

const numbers = new Intl.NumberFormat("en", { maximumFractionDigits: 3 });

function measurement(value: number, metric: ReadingMetric) {
  return `${numbers.format(value)} ${sensorMetrics[metric].unit}`;
}

function readingSource(row: Reading, label: string, time: Intl.DateTimeFormat): AssistantSource {
  return { id: `sensor-reading:${row.id}`, label: `${label} reading`, detail: `${measurement(row.value, row.metric)} at ${time.format(new Date(row.recordedAt))}` };
}

function trendSummary(readings: Reading[], window: NonNullable<ReturnType<typeof readingWindow>>) {
  const first = readings[0];
  const last = readings.at(-1);
  if (!first || !last) return { text: `There are no readings in the past ${window.label}.`, evidence: [] };
  if (readings.length === 1) return { text: `There is one reading in the past ${window.label}. A second reading is needed to compare values.`, evidence: [first] };
  const delta = last.value - first.value;
  let low = first;
  let high = first;
  for (const reading of readings) {
    if (reading.value < low.value) low = reading;
    if (reading.value > high.value) high = reading;
  }
  const difference = last.metric === "humidity" ? `${numbers.format(Math.abs(delta))} percentage points` : measurement(Math.abs(delta), last.metric);
  const change = delta === 0 ? "the first and last values were equal" :
    `the last value was ${difference} ${delta > 0 ? "higher" : "lower"} than the first`;
  return { text: `Over the past ${window.label}, ${readings.length} readings ranged from ${measurement(low.value, first.metric)} to ${measurement(high.value, first.metric)}, and ${change}.`,
    evidence: [first, low, high, last] };
}

export function buildSensorAnswer(workspace: Workspace, property: Property, question: string, context: {
  previousQuestion?: string;
  previousSources?: AssistantSource[];
  assetId?: string;
}): AssistantAnswer {
  const now = Date.now();
  const previous = context.previousQuestion;
  const choices = requestedMetrics(question);
  const metrics = choices.length || context.assetId ? choices : requestedMetrics(previous ?? "");
  const candidates = streamsFor(workspace, property).filter(([, stream]) => !metrics.length || metrics.includes(stream.metric));
  const currentMatches = nameMatches(candidates, question);
  const previouslyCited = new Set(context.previousSources?.map(source => source.id));
  const inherited = !choices.length && previous && !/\b(?:all sensors|every sensor|property-wide)\b/i.test(question)
    ? candidates.filter(([id]) => previouslyCited.has(id)) : [];
  let picked = candidates;
  if (currentMatches.length) picked = currentMatches;
  else if (context.assetId) picked = candidates.filter(([, stream]) => stream.assetId === context.assetId);
  else if (inherited.length) picked = inherited;
  const enabled = workspace.sensorSettings.some(settings => settings.propertyId === property.id && settings.enabled);
  const settingSource: AssistantSource = { id: `sensor-settings:${property.id}`, label: `${property.name} sensor settings`,
    detail: enabled ? "Automated ingestion is enabled for this property." : "Automated ingestion is off for this property." };

  if (!picked.length) return { text: `There are no matching sensor readings or connections in the records for ${property.name}.`,
    method: "local", sources: [settingSource] };

  const window = readingWindow(question) ?? (previous ? readingWindow(previous) : undefined);
  const compare = window ?? { milliseconds: 7 * 86_400_000, label: "7 days" };
  const combined = [question, previous ?? ""].join(" ");
  const wantsTrend = !!window || /\b(?:trend|chang(?:e|ed|ing)|increas\w*|decreas\w*|rising|falling|compare|spike)\b/i.test(combined);
  const wantsAlerts = /\b(?:alerts?|anomal(?:y|ies)|leak|unusual)\b/i.test(combined);
  const dismissed = /\bdismissed\b/i.test(question) || !/\bopen\b/i.test(question) && /\bdismissed\b/i.test(previous ?? "");
  const selectedAlerts = (stream: Stream) => stream.alerts.filter(alert => alert.status === (dismissed ? "dismissed" : "open") &&
    (!window || Date.parse(alert.createdAt) >= now - window.milliseconds));
  const time = new Intl.DateTimeFormat("en", { timeZone: property.timeZone, year: "numeric", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "shortOffset" });
  const sources = new Map<string, AssistantSource>([[settingSource.id, settingSource]]);
  const sections = picked.sort(([, a], [, b]) => (wantsAlerts ? selectedAlerts(b).length - selectedAlerts(a).length : 0) ||
    (b.readings.at(-1)?.recordedAt ?? "").localeCompare(a.readings.at(-1)?.recordedAt ?? "")).slice(0, 4).map(([id, stream]) => {
    const latest = stream.readings.at(-1);
    const sensor = stream.connection;
    const freshness = sensor && sensorFreshness(sensor, latest, now);
    const status = sensor ? [sensor.state === "paused" ? "The source is paused." : "",
      freshness === "Readings delayed" ? "A new reading is overdue for this reporting interval." : "",
      freshness === "Reporting" && enabled && sensor.state === "active" ? "The source has reported recently." : ""].filter(Boolean).join(" ")
      : "Manually recorded readings.";
    const label = `${stream.label} (${sensorMetrics[stream.metric].label.toLowerCase()})`;
    const latestSource = latest && readingSource(latest, stream.label, time);
    if (latestSource) sources.set(latestSource.id, latestSource);
    const parts = [`${label}.`, latestSource ? `Latest saved reading was ${latestSource.detail}.` : "There are no readings on file."];
    if (status) parts.push(status);
    let baselineText = "";
    if (sensor && latest) {
      const baseline = sensorBaseline(sensor, stream.readings, property.timeZone);
      baselineText = baseline.center === undefined ? `The baseline is still building (${baseline.samples} qualifying readings across ${baseline.days} days).`
        : `The baseline is ${measurement(baseline.center, stream.metric)} from ${baseline.samples} earlier readings across ${baseline.days} days.`;
      parts.push(baselineText);
    }
    sources.set(id, { id, label, detail: [sensor && `Configured interval ${sensor.expectedIntervalMinutes} min.`, status, baselineText].filter(Boolean).join(" ") });
    if (wantsTrend) {
      const recent = stream.readings.filter(row => Date.parse(row.recordedAt) >= now - compare.milliseconds);
      const trend = trendSummary(recent, compare);
      parts.push(trend.text);
      for (const reading of trend.evidence) {
        const source = readingSource(reading, stream.label, time);
        sources.set(source.id, source);
      }
    }
    const alerts = selectedAlerts(stream);
    if (wantsAlerts || alerts.length) {
      parts.push(alerts.length ? `${alerts.length} ${dismissed ? "dismissed" : "open"} ${alerts.length === 1 ? "alert" : "alerts"}.`
        : `There are no ${dismissed ? "dismissed" : "open"} alerts for this source${window ? ` in the past ${window.label}` : ""}.`);
      for (const alert of alerts.slice(0, 2)) {
        const alertId = `sensor-alert:${alert.id}`;
        parts.push(`${alert.title}. ${alert.explanation}`);
        sources.set(alertId, { id: alertId, label: alert.title, detail: `${alert.status} · ${time.format(new Date(alert.createdAt))} · ${alert.explanation} ${alert.recommendation}` });
        const evidence = new Set(alert.readingIds);
        for (const reading of stream.readings.filter(row => evidence.has(row.id)).slice(0, 3)) {
          const source = readingSource(reading, stream.label, time);
          sources.set(source.id, source);
        }
      }
    }
    return parts.join(" ");
  });
  const introduction = `Sensor records for ${property.name}. ${settingSource.detail}`;
  const extra = picked.length > sections.length ? ` Showing ${sections.length} of ${picked.length} matching sources. Name a sensor to narrow the results.` : "";
  return { text: `${introduction}${extra}\n\n${sections.join("\n\n")}`, sources: [...sources.values()], method: "local" };
}
