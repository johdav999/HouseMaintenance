import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readdir, rmdir, unlink } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

const portProbe = createServer();
portProbe.listen(0, "127.0.0.1");
await once(portProbe, "listening");
const { port } = portProbe.address();
await new Promise((resolve) => portProbe.close(resolve));

const storage = await mkdtemp(join(tmpdir(), "house-maintenance-smoke-"));
const database = join(storage, "workspace.sqlite");
const token = randomBytes(32).toString("base64url");
const base = `http://127.0.0.1:${port}`;
const authorization = { Authorization: `Bearer ${token}` };
const pathname = "/api/workspace";

async function start() {
  const server = spawn(process.execPath, [
    "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port),
  ], {
    stdio: "inherit",
    env: {
      ...process.env,
      HOUSEMAINTENANCE_DEMO: "0",
      HOUSEMAINTENANCE_DB_PATH: database,
      HOUSEMAINTENANCE_ACCESS_TOKEN: token,
      HOUSEMAINTENANCE_PUBLIC_ORIGIN: "",
      OPENAI_API_KEY: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });
  const stop = async () => {
    if (server.exitCode !== null || server.signalCode !== null) return;
    const exited = once(server, "exit");
    server.kill();
    await exited;
  };
  try {
    for (let attempt = 0; attempt < 120; attempt += 1) {
      if (server.exitCode !== null) throw new Error(`Next.js exited with ${server.exitCode}`);
      const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1000) }).catch(() => undefined);
      if (response?.ok) {
        assert.deepEqual(await response.json(), { status: "ok" });
        return stop;
      }
      await pause(250);
    }
    throw new Error("Next.js did not become ready.");
  } catch (error) {
    await stop();
    throw error;
  }
}

async function request(path, init, expected = 200) {
  const headers = new Headers(init?.headers);
  if (init?.method && init.method !== "GET" && !headers.has("Origin")) headers.set("Origin", base);
  const response = await fetch(`${base}${path}`, { ...init, headers, signal: AbortSignal.timeout(8000) });
  assert.equal(response.status, expected, `${init?.method ?? "GET"} ${path}: ${await response.clone().text()}`);
  return response;
}

async function command(payload) {
  const response = await request(pathname, {
    method: "POST",
    headers: { ...authorization, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return response.json();
}

let stop = async () => {};
try {
  stop = await start();
  await request("/");
  await request(pathname, undefined, 401);
  await request(`${pathname}/session`, {
    method: "POST",
    headers: { ...authorization, Origin: "https://unrelated.example" },
  }, 403);
  const loggedIn = await request(`${pathname}/session`, { method: "POST", headers: authorization }, 204);
  const cookie = loggedIn.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/i);
  await request(pathname, { headers: { Cookie: cookie.split(";")[0] } });

  const created = await command({
    type: "addProperty", name: "Smoke-test home", location: "Stockholm", timeZone: "Europe/Stockholm", currency: "SEK",
  });
  const propertyId = created.properties[0].id;
  const equipment = await command({
    type: "addAsset", propertyId, name: "Heat pump", category: "Heating", location: "Utility room",
    installedOn: "2025-01-31", warrantyExpiresOn: "2029-01-31", serviceIntervalMonths: 12, serviceCostMinor: 125000,
  });
  const assetId = equipment.assets[0].id;
  const task = equipment.tasks.find((item) => item.source === "service" && item.assetId === assetId);
  assert.ok(task);
  const maintained = await command({ type: "completeTask", propertyId, taskId: task.id, notes: "Smoke-test service" });
  assert.equal(maintained.history[0].taskId, task.id);
  assert.ok(maintained.tasks.some((item) => item.id !== task.id && item.source === "service" && item.status === "open"));

  const costs = await command({
    type: "addExpense", propertyId, assetId, description: "Heat pump service", amountMinor: 125000, date: "2026-01-31",
  });
  assert.equal(costs.expenses[0].amountMinor, 125000);
  assert.ok(costs.forecast.some((year) => year.propertyId === propertyId));

  const result = await command({
    type: "addDiagnosis", propertyId, symptoms: "I smell a gas leak near the boiler.",
  });
  assert.equal(result.diagnoses[0].urgency, "emergency");

  const evidence = new FormData();
  evidence.set("propertyId", propertyId);
  evidence.set("file", new File(["Heat pump\nModel: Fixture 123"], "service-note.txt", { type: "text/plain" }));
  const proposed = await request("/api/evidence", { method: "POST", headers: authorization, body: evidence });
  assert.equal((await proposed.json()).proposal.method, "text");

  const attachment = new FormData();
  attachment.set("propertyId", propertyId);
  attachment.set("assetId", assetId);
  attachment.set("type", "manual");
  attachment.set("file", new File(["Fixture service manual"], "manual.txt", { type: "text/plain" }));
  const uploaded = await request("/api/attachments", { method: "POST", headers: authorization, body: attachment }, 201);
  const saved = (await uploaded.json()).attachment;

  await stop();
  stop = await start();
  const snapshot = await (await request(pathname, { headers: authorization })).json();
  assert.equal(snapshot.properties[0].id, propertyId);
  assert.equal(snapshot.history[0].notes, "Smoke-test service");
  const query = new URLSearchParams({ propertyId, assetId });
  const file = await request(`/api/attachments/${saved.id}?${query}`, { headers: authorization });
  assert.match(file.headers.get("content-disposition"), /^attachment/);
  assert.equal(await file.text(), "Fixture service manual");
  console.log("App smoke check passed (health, access, SQLite restart, maintenance, expenses, safety, and evidence).");
} finally {
  await stop();
  const files = await readdir(storage);
  for (const name of files) {
    if (["workspace.sqlite", "workspace.sqlite-wal", "workspace.sqlite-shm"].includes(name)) await unlink(join(storage, name));
  }
  await rmdir(storage);
}
