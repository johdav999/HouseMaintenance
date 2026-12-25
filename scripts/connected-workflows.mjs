import { readFile } from "node:fs/promises";
import { backupWorkspace, restoreWorkspace, verifyWorkspaceBackup } from "../src/server/workspace-backup.mjs";
import { readMetadata, withDatabaseTransaction } from "../src/server/workspace-database.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const api = "/api/workspace";
const tokenPath = "/api/sensors/token";
const ingestPath = "/api/sensors/ingest";

function send(request, path, headers, body, status = 200) {
  return request(path, { method: "POST", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body) }, status).then(response => response.json());
}

export async function testConnectedWorkflows({ request, headers, propertyId, assetId, expenseId }) {
  const post = (body, status) => send(request, api, headers, { propertyId, ...body }, status);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date());
  const year = Number(today.slice(0, 4));
  await post({ type: "setFinanceSettings", lowInflationBps: 100, baseInflationBps: 200, highInflationBps: 440,
    openingReserveMinor: 600000, annualSavingsMinor: 120000 });
  await post({ type: "setFinanceBudget", year, budgetMinor: 1400000 });
  const project = { type: "addFinanceProject", requestId: randomUUID(), status: "inProgress",
    name: "Heat pump renewal", estimateMinor: 200000, plannedOn: today };
  const id = (await post(project)).financeProjects.at(-1).id;
  assert.equal((await post(project)).financeProjects.at(-1).id, id);
  const link = { type: "setFinanceExpenseLink", expenseId, projectId: id, linked: true };
  await post(link);
  const snapshot = await post(link);
  const query = new URLSearchParams({ propertyId, horizon: "20", scenario: "high", budgetYear: String(year) });
  const reportUrl = "/api/finance?" + query;
  const report = await (await request(reportUrl, { headers })).json();
  assert.equal(report.years.length, 20);
  assert.equal(report.inflationBps, 440);
  assert.equal(report.budget.budgetMinor, 1400000);
  assert.equal(report.budget.actualMinor, snapshot.expenses.filter(row => row.propertyId === propertyId &&
    row.date.slice(0, 4) === today.slice(0, 4) && row.date <= today).reduce((sum, row) => sum + row.amountMinor, 0));
  const result = report.projects.find(row => row.id === id);
  assert.equal(result.actualMinor, 123575);
  assert.equal(result.remainingMinor, 200000 - result.actualMinor);
  assert.deepEqual(result.expenseIds, [expenseId]);
  for (const [format, signature] of [["xlsx", "PK"], ["pdf", "%PDF-"]]) {
    const download = await request(reportUrl + "&format=" + format, { headers });
    assert.ok(download.headers.get("content-disposition").endsWith("." + format + '"'));
    assert.equal(Buffer.from(await download.arrayBuffer()).subarray(0, signature.length).toString(), signature);
  }
  await post({ type: "setSensorIngestion", enabled: true });
  const added = await post({ type: "createSensor", assetId, name: "Utility humidity", metric: "humidity", expectedIntervalMinutes: 30 });
  const sensorId = added.sensorConnections.at(-1).id;
  const tokenResult = await send(request, tokenPath, headers, { action: "issue", propertyId, sensorId });
  const sensorHeaders = { Authorization: "Bearer " + tokenResult.token };
  await request(api, { headers: sensorHeaders }, 403);
  await request(reportUrl, { headers: sensorHeaders }, 403);
  const now = Date.now();
  const readings = [
    ...Array.from({ length: 10 }, (_, n) => ({ recordedAt: new Date(now - (11 - n) * 86400000).toISOString(),
      value: 42 + n % 2, unit: "%" })),
    ...[4, 3, 2, 1, 0].map(step => ({ recordedAt: new Date(now - step * 1800000).toISOString(), value: 82, unit: "%" })),
  ];
  const batch = { sensorId, readings };
  assert.equal((await send(request, ingestPath, sensorHeaders, { ...batch, mode: "test" })).added, readings.length);
  assert.equal((await send(request, ingestPath, sensorHeaders, batch, 201)).added, readings.length);
  assert.equal((await send(request, ingestPath, sensorHeaders, batch)).duplicates, batch.readings.length);
  const fresh = await (await request(api, { headers })).json();
  const alert = fresh.alerts.find(row => row.sensorId === sensorId);
  assert.ok(alert?.readingIds.length);
  const review = { type: "planAlert", alertId: alert.id };
  const other = fresh.properties.find(row => row.id !== propertyId);
  await post({ ...review, propertyId: other.id }, 404);
  await post(review);
  const repeat = await post(review);
  const reviews = repeat.tasks.filter(task => task.alertId === alert.id);
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].assetId, assetId);
  assert.ok(reviews[0].reason.includes(alert.explanation));
  const finished = await post({ type: "completeTask", taskId: reviews[0].id });
  assert.equal(finished.alerts.find(row => row.id === alert.id).status, "open");
  assert.equal((await post(review)).tasks.filter(task => task.alertId === alert.id).length, 1);
  return { id, batch, sensorHeaders, expenseId, alertId: alert.id };
}

export async function verifyReplicas({ request, replica, headers, propertyId }) {
  assert.deepEqual(await (await replica("/api/ready")).json(), { status: "ready" });
  assert.equal((await (await replica(api, { headers })).json()).access.role, "owner");
  const project = { type: "addFinanceProject", propertyId, requestId: randomUUID(), status: "inProgress",
    name: "One project across two instances", estimateMinor: 240000,
    plannedOn: new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date()) };
  const writes = await Promise.all([request, replica].map(client => send(client, api, headers, project)));
  const ids = writes.map(result => result.financeProjects.filter(row => row.name === project.name).map(row => row.id));
  assert.equal(ids[0].length, 1);
  assert.deepEqual(ids[0], ids[1]);
  const final = await (await request(api, { headers })).json();
  assert.deepEqual(final.financeProjects.filter(row => row.name === project.name).map(row => row.id), ids[0]);
  console.log("Shared PostgreSQL sessions and concurrent project retries passed on two application instances.");
}

export async function checkConnectedAfterRestart({ request, replica, headers, propertyId, persisted, connected }) {
  const { id, batch, sensorHeaders, expenseId } = connected;
  assert.equal(persisted.financeSettings[0].highInflationBps, 440);
  assert.equal(persisted.financeBudgets[0].budgetMinor, 1400000);
  assert.deepEqual(persisted.financeProjects.find(row => row.id === id).expenseIds, [expenseId]);
  assert.equal(persisted.sensorSettings.find(row => row.propertyId === propertyId).enabled, true);
  assert.ok(persisted.sensorConnections.some(row => row.id === batch.sensorId));
  assert.equal(persisted.readings.filter(row => row.sensorId === batch.sensorId).length, batch.readings.length);
  assert.equal(persisted.tasks.find(task => task.alertId === connected.alertId).status, "completed");
  assert.ok(!JSON.stringify(persisted).includes("hm_sensor_"));
  assert.equal((await send(request, ingestPath, sensorHeaders, batch)).duplicates, batch.readings.length);
  if (replica) assert.equal((await send(replica, ingestPath, sensorHeaders, batch)).duplicates, batch.readings.length);
  await send(request, tokenPath, headers, { action: "revoke", propertyId, sensorId: batch.sensorId });
  await send(request, ingestPath, sensorHeaders, batch, 401);
  if (replica) await send(replica, ingestPath, sensorHeaders, batch, 401);
}

export async function testPopulatedBackup({ config, archive, target, connected, propertyId, verified }) {
  // Export while the sensor credential is still active, then prove it cannot travel with the data.
  await backupWorkspace(archive, config);
  const bytes = await readFile(archive, "utf8");
  assert.doesNotMatch(bytes, /sensor_ingest_digest:|household:sessions|deviceDigest|hm_sensor_/);
  const counts = await verifyWorkspaceBackup(archive);
  assert.ok(counts.attachments >= 2 && counts.bytes > 0);
  assert.deepEqual(await restoreWorkspace(archive, target), counts);
  await withDatabaseTransaction(async database => {
    const metadata = await readMetadata(database);
    assert.equal(JSON.parse(metadata.get("household:subscription")).revision, 9);
    assert.ok(!metadata.has("sensor_ingest_digest:" + connected.batch.sensorId));
    const find = async (kind, id) => {
      const [row] = await database.all("SELECT payload FROM workspace_records WHERE kind = ? AND id = ? AND property_id = ?",
        kind, id, propertyId);
      assert.ok(row, "Missing restored " + kind);
      return JSON.parse(row.payload);
    };
    assert.deepEqual((await find("financeProjects", connected.id)).expenseIds, [verified.expenseId]);
    assert.equal((await find("requests", verified.requestId)).completion.expenseId, verified.expenseId);
    assert.equal((await find("expenses", verified.expenseId)).serviceRequestId, verified.requestId);
    assert.equal((await find("sensorConnections", connected.batch.sensorId)).metric, "humidity");
    assert.equal((await find("alerts", connected.alertId)).sensorId, connected.batch.sensorId);
  }, target);
}
