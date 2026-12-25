import assert from "node:assert/strict";
import { mkdtemp, readdir, rmdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hooks } from "./register-typescript.mjs";

const storage = await mkdtemp(join(tmpdir(), "house-maintenance-sensors-"));
process.env.HOUSEMAINTENANCE_DB_PATH = join(storage, "workspace.sqlite");
process.env.HOUSEMAINTENANCE_DEMO = "0";
process.env.HOUSEMAINTENANCE_DATABASE_URL = "";
process.env.HOUSEMAINTENANCE_PUBLIC_ORIGIN = "";
const ownerToken = "workspace-owner-sensor-test-only";
process.env.HOUSEMAINTENANCE_ACCESS_TOKEN = ownerToken;

const local = "http://127.0.0.1:3000";
const origin = "https://house-maintenance.example";
function request(path, data, token = ownerToken, base = local, headers = {}) {
  return new Request(`${base}${path}`, {
    method: data === undefined ? "GET" : "POST",
    headers: { ...(data === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: data === undefined || typeof data === "string" ? data : JSON.stringify(data),
  });
}

async function body(response, code = 200) {
  const data = await response.json();
  assert.equal(response.status, code, JSON.stringify(data));
  assert.equal(response.headers.get("cache-control"), "no-store");
  return data;
}

const baselineDays = [5, 4, 3];
const minute = 60_000;
const now = Date.now();
const at = (offsetMinutes, value) => ({ recordedAt: new Date(now + offsetMinutes * minute).toISOString(), value });
const recent = [at(-10, 54)];

try {
  const { readWorkspace, writeWorkspace, withWorkspaceMetadata } = await import("../src/server/workspace-store.ts");
  const { accounts, accountKey, digest } = await import("../src/server/household-credentials.ts");
  const { previewSensorBatch, recordSensorBatch, sensorDigestKey } = await import("../src/server/sensors.ts");
  const { sensorBaseline, sensorReadings } = await import("../src/domain/sensors.ts");
  const workspaceApi = await import("../src/app/api/workspace/route.ts");
  const ingestApi = await import("../src/app/api/sensors/ingest/route.ts");
  const tokenApi = await import("../src/app/api/sensors/token/route.ts");
  const importApi = await import("../src/app/api/sensors/import/route.ts");

  const propertyDetails = { location: "Stockholm", currency: "SEK", timeZone: "Europe/Stockholm" };
  await writeWorkspace({ type: "addProperty", name: "House", ...propertyDetails });
  const { properties: [property, workshop] } = await writeWorkspace({ type: "addProperty", name: "Workshop", ...propertyDetails });
  const propertyId = property.id;
  const otherProperty = workshop.id;
  const sensorDetails = { name: "Attic", metric: "humidity", expectedIntervalMinutes: 15 };
  await writeWorkspace({ type: "createSensor", propertyId, ...sensorDetails });
  const { sensorConnections: [sensor, other] } = await writeWorkspace({ type: "createSensor", propertyId: otherProperty, ...sensorDetails });
  const sensorId = sensor.id;
  const scope = { propertyId, sensorId };
  const tokenPath = "/api/sensors/token";
  const statusPath = `${tokenPath}?${new URLSearchParams(scope)}`;
  const ingestPath = "/api/sensors/ingest";
  const importPath = "/api/sensors/import";
  const payload = { sensorId, readings: recent };
  const paused = { type: "setSensorIngestion", propertyId, enabled: false };
  const enabled = { ...paused, enabled: true };

  await body(await tokenApi.POST(request(tokenPath, { ...scope, propertyId: otherProperty, action: "issue" })), 404);
  const issued = await body(await tokenApi.POST(request(tokenPath, { ...scope, action: "issue" })));
  assert.match(issued.token, /^hm_sensor_[\w-]{43}$/);
  assert.deepEqual(await body(await tokenApi.GET(request(statusPath))), { active: true });
  await withWorkspaceMetadata(metadata => {
    const stored = metadata.get(sensorDigestKey(sensorId));
    assert.equal(stored, digest(issued.token));
    assert.notEqual(stored, issued.token);
  });
  assert(!JSON.stringify(await readWorkspace()).includes(issued.token));
  await body(await ingestApi.POST(request(ingestPath, payload, issued.token)), 403);
  await body(await workspaceApi.GET(request("/api/workspace", undefined, issued.token)), 403);
  delete process.env.HOUSEMAINTENANCE_ACCESS_TOKEN;
  await body(await workspaceApi.GET(request("/api/workspace", undefined, issued.token)), 403);
  process.env.HOUSEMAINTENANCE_ACCESS_TOKEN = ownerToken;
  await body(await workspaceApi.POST(request("/api/workspace", enabled, issued.token)), 403);
  await body(await tokenApi.GET(request(statusPath, undefined, issued.token)), 403);
  await body(await importApi.POST(request(importPath, { ...scope, readings: recent }, issued.token)), 403);

  await body(await workspaceApi.POST(request("/api/workspace", enabled)));
  await body(await ingestApi.POST(request(ingestPath, { ...payload, sensorId: other.id }, issued.token)), 401);
  await body(await ingestApi.POST(request(ingestPath, payload, "")), 401);
  await body(await ingestApi.POST(request(ingestPath, payload)), 401);
  await body(await ingestApi.POST(request(ingestPath, payload, issued.token, "http://192.0.2.1:3000")), 403);
  await body(await ingestApi.POST(request(ingestPath, payload, issued.token, local, { Origin: "https://other.example" })), 403);
  await body(await ingestApi.POST(request(ingestPath, payload, issued.token, local, { "Content-Type": "text/plain" })), 415);
  await body(await ingestApi.POST(request(ingestPath, "{".padEnd(100_000), issued.token)), 413);
  await body(await ingestApi.POST(request(ingestPath, { ...payload, propertyId: otherProperty }, issued.token)), 400);

  process.env.HOUSEMAINTENANCE_PUBLIC_ORIGIN = origin;
  assert.deepEqual(await body(await ingestApi.POST(request(ingestPath, { ...payload, mode: "test" }, issued.token))), {
    added: 1, duplicates: 0, test: true,
  });
  assert.equal((await readWorkspace()).readings.length, 0);
  const attempts = await Promise.all([
    ingestApi.POST(request(ingestPath, payload, issued.token)), ingestApi.POST(request(ingestPath, payload, issued.token)),
  ]);
  assert.deepEqual(attempts.map(result => result.status).sort(), [200, 201]);
  for (const result of attempts) assert.deepEqual(await body(result, result.status),
    { added: result.status === 201 ? 1 : 0, duplicates: result.status === 201 ? 0 : 1, test: false });
  process.env.HOUSEMAINTENANCE_PUBLIC_ORIGIN = "";

  const conflict = { ...recent[0], value: 55 };
  assert.deepEqual(await body(await ingestApi.POST(request(ingestPath, { sensorId, mode: "test", readings: [conflict, conflict] }, issued.token))), {
    added: 1, duplicates: 1, test: true,
  });
  await body(await ingestApi.POST(request(ingestPath, { sensorId, readings: [at(-5, 53), conflict] }, issued.token)), 409);
  assert.equal((await readWorkspace()).readings.length, 1);
  await body(await importApi.POST(request(importPath, { ...scope, propertyId: otherProperty, readings: recent })), 404);
  const preview = await body(await importApi.POST(request(importPath, { ...scope, readings: [
    { value: 52, recordedAt: "2024-10-27T02:25:00.123456+02:00" },
    { value: 51, recordedAt: "2024-10-27T02:25:00.123456+01:00" },
    { value: 52, recordedAt: "2024-10-27T00:25:00.123Z" },
  ] })));
  assert.equal(preview.added, 2);
  assert.equal(preview.duplicates, 1);
  assert.equal(preview.rows[1].recordedAt, "2024-10-27T01:25:00.123Z");
  for (const sample of [
    { value: 101, recordedAt: recent[0].recordedAt }, { value: 20, recordedAt: "2024-02-31T12:15:00Z" },
    { value: 20, recordedAt: "2024-03-01T12:15:00" }, { value: 20, recordedAt: at(10, 0).recordedAt },
    { value: 20, recordedAt: recent[0].recordedAt, unit: "kWh" },
  ]) await body(await importApi.POST(request(importPath, { ...scope, readings: [sample] })), 400);
  await body(await importApi.POST(request(importPath, { ...scope, readings: Array(251).fill(recent[0]) })), 400);
  await body(await workspaceApi.POST(request("/api/workspace", { type: "importSensorReadings", ...scope,
    readings: preview.rows.map(({ recordedAt, value }) => ({ recordedAt, value })) })));
  assert.equal((await readWorkspace()).readings.length, 3);

  const replacement = await body(await tokenApi.POST(request(tokenPath, { ...scope, action: "issue" })));
  assert.notEqual(replacement.token, issued.token);
  await body(await ingestApi.POST(request(ingestPath, payload, issued.token)), 401);
  await body(await ingestApi.POST(request(ingestPath, payload, replacement.token)));
  await writeWorkspace({ type: "updateSensor", ...scope, ...sensorDetails, state: "paused" });
  await body(await ingestApi.POST(request(ingestPath, payload, replacement.token)), 403);
  await body(await ingestApi.POST(request(ingestPath, { ...payload, mode: "test" }, replacement.token)), 403);
  assert.equal((await body(await importApi.POST(request(importPath, { ...scope, readings: recent })))).duplicates, 1);
  await writeWorkspace({ type: "updateSensor", ...scope, ...sensorDetails, state: "active" });
  await writeWorkspace(paused);
  await body(await ingestApi.POST(request(ingestPath, payload, replacement.token)), 403);
  await body(await tokenApi.POST(request(tokenPath, { ...scope, action: "revoke" })));
  assert.deepEqual(await body(await tokenApi.GET(request(statusPath))), { active: false });
  await writeWorkspace(enabled);
  await body(await ingestApi.POST(request(ingestPath, payload, replacement.token)), 401);

  const editor = "editor-sensor-fixture";
  const viewer = "viewer-sensor-fixture";
  const accountOwner = "account-owner-sensor-fixture";
  await withWorkspaceMetadata(metadata => {
    assert.equal(accounts(metadata).length, 0);
    metadata.set(accountKey, JSON.stringify([
      { id: "alice", username: "alice", name: "Alice", role: "owner", deviceDigest: digest(accountOwner) },
      { id: "bob", username: "bob", name: "Bob", role: "editor", deviceDigest: digest(editor) },
      { id: "lee", username: "lee", name: "Lee", role: "viewer", deviceDigest: digest(viewer) },
    ]));
  });
  await body(await workspaceApi.POST(request("/api/workspace", enabled, editor)), 403);
  await body(await workspaceApi.POST(request("/api/workspace", { type: "createSensor", propertyId, ...sensorDetails }, editor)), 403);
  await body(await tokenApi.POST(request(tokenPath, { ...scope, action: "issue" }, editor)), 403);
  await body(await tokenApi.GET(request(statusPath, undefined, editor)), 403);
  await body(await importApi.POST(request(importPath, { ...scope, readings: recent }, viewer)), 403);
  await body(await importApi.POST(request(importPath, { ...scope, readings: recent }, editor)));
  await body(await workspaceApi.POST(request("/api/workspace", { type: "importSensorReadings", ...scope, readings: recent }, editor)));
  await body(await tokenApi.POST(request(tokenPath, { ...scope, action: "issue" }, accountOwner)));

  const firmwareSensors = [
    { metric: "humidity", normal: 50, unusual: 72, cadence: 60, recentMinutes: [120, 60, 0], title: /humidity/i },
    { metric: "temperature", normal: 22, unusual: 15, cadence: 15, recentMinutes: [30, 15, 0], title: /temperature below/i },
    { metric: "energy", normal: 0.1, unusual: 0.3, cadence: 30, recentMinutes: [60, 30, 0], title: /energy use/i },
    { metric: "waterFlow", normal: 0, unusual: 0.4, cadence: 10, recentMinutes: [30, 20, 10, 0], title: /water flow/i },
  ];
  for (const { metric, normal, unusual, cadence, recentMinutes, title } of firmwareSensors) {
    const sensor = { propertyId, id: metric, name: "Test device", metric, expectedIntervalMinutes: cadence, state: "active" };
    const input = { readings: [], alerts: [] };
    const history = baselineDays.flatMap(days => [0, 5, 10].map(minutes => at(-days * 1440 - minutes, normal)));
    const observations = recentMinutes.map(minutes => at(-minutes, unusual));
    recordSensorBatch(input, property, sensor, observations, now);
    assert.equal(input.alerts.length, 0, "An alert requires a baseline");
    recordSensorBatch(input, property, sensor, history, now);
    assert.equal(input.alerts.length, 0, "The historical backfill does not emit an alert");
    recordSensorBatch(input, property, sensor, [at(cadence, unusual)], now + cadence * minute);
    assert.equal(input.alerts.length, 1, "A new reading can emit an alert");
    assert.match(input.alerts[0].title, title);
    assert.match(input.alerts[0].explanation, /9 readings on 3 days/);
    assert.equal(input.alerts[0].readingIds.length, 3);
    assert(input.alerts[0].readingIds.every(id => input.readings.some(row => row.id === id && row.sensorId === sensor.id)));
    assert.equal(sensorBaseline(sensor, sensorReadings(sensor, input.readings), property.timeZone).center, normal);
    input.alerts[0].status = "dismissed";
    recordSensorBatch(input, property, sensor, [at(cadence * 2, unusual)], now + cadence * 2 * minute);
    assert.equal(input.alerts.length, 1, "A continuing episode keeps its dismissal");
    recordSensorBatch(input, property, sensor, [at(cadence * 3, normal)], now + cadence * 3 * minute);
    const next = recentMinutes.map(minutes => at(480 - minutes, unusual));
    recordSensorBatch(input, property, sensor, next, now + 480 * minute);
    assert.equal(input.alerts.length, 2, "A new episode can open another alert");
    const gapped = { readings: [], alerts: [] };
    recordSensorBatch(gapped, property, sensor, [...history, at(-480, unusual), at(-240, unusual), at(0, unusual)], now);
    assert.equal(gapped.alerts.length, 0, "Gaps do not count as sustained evidence");
    const stale = { readings: [], alerts: [] };
    recordSensorBatch(stale, property, sensor, [...history, ...observations], now + 6 * 60 * minute);
    assert.equal(stale.alerts.length, 0, "Stale observations stay in history without opening an alert");
  }

  const delayed = { readings: [], alerts: [] };
  const waterSensor = { propertyId, id: "delayed-water", name: "Delayed water meter", metric: "waterFlow", expectedIntervalMinutes: 10 };
  const waterHistory = baselineDays.flatMap(days => [0, 5, 10].map(minutes => at(-days * 1440 - minutes, 0.2)));
  recordSensorBatch(delayed, property, waterSensor, [...waterHistory, at(-30, 0.3), at(-25, 0.3), at(0, 0.3)], now);
  assert.equal(delayed.alerts.length, 0);
  recordSensorBatch(delayed, property, waterSensor, [at(-10, 0.3)], now);
  assert.equal(delayed.alerts.length, 1, "A delayed reading can complete a fresh run at the flow threshold");
  recordSensorBatch(delayed, property, waterSensor, [at(-10, 0.3)], now);
  assert.equal(delayed.alerts.length, 1, "A retry keeps the original alert");

  const exactEnergy = { readings: [], alerts: [] };
  const energySensor = { propertyId, id: "exact-energy", name: "Energy meter", metric: "energy", expectedIntervalMinutes: 15 };
  const energyHistory = baselineDays.flatMap(days => [0, 5, 10].map(minutes => at(-days * 1440 - minutes, 0.1)));
  recordSensorBatch(exactEnergy, property, energySensor, [...energyHistory, at(-22.5, 0.15), at(-11.25, 0.15), at(0, 0.15)], now);
  assert.match(exactEnergy.alerts[0]?.explanation, /over 22\.5 minutes/);

  const temperature = { ...sensor, metric: "temperature" };
  assert.equal(previewSensorBatch({ readings: [] }, temperature, [{ ...recent[0], value: 68, unit: "°F" }]).rows[0].value, 20);
  const energy = { ...sensor, metric: "energy" };
  assert.equal(previewSensorBatch({ readings: [] }, energy, [{ ...recent[0], value: 125, unit: "Wh" }]).rows[0].value, 0.125);
  const water = { ...sensor, metric: "waterFlow" };
  assert.equal(previewSensorBatch({ readings: [] }, water, [{ ...recent[0], value: 1, unit: "US gal/min" }]).rows[0].value, 3.785411784);
  console.log("Sensor scope, authorization, ingest, preview, deduplication and anomaly checks passed.");
} finally {
  hooks.deregister();
  for (const file of await readdir(storage)) await unlink(join(storage, file));
  await rmdir(storage);
}
