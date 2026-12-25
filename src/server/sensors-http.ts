import { sensorTokenPrefix } from "../domain/sensors";
import { digest, randomToken, sameSecret } from "./household-credentials";
import { previewSensorBatch, recordSensorBatch, scopedSensor, sensorDigestKey, sensorIngestionEnabled } from "./sensors";
import { accessFailure, bearer, checkAccountTransport, noCache, resolveAccess } from "./workspace-auth";
import { putMetadata } from "./workspace-database.mjs";
import { readWorkspace, writeWorkspaceChange } from "./workspace-store";
import { object, requiredText, WorkspaceError } from "./workspace-validation";

const maxBodyBytes = 96 * 1024;

async function sensorInput(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new WorkspaceError("Send an application/json body.", 415);
  }
  if (Number(request.headers.get("content-length")) > maxBodyBytes) throw new WorkspaceError("Sensor batch is too large.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new WorkspaceError("A JSON request body is required.");
  const data = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let input = "";
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      bytes += chunk.value.byteLength;
      if (bytes > maxBodyBytes) throw new WorkspaceError("Sensor batch is too large.", 413);
      input += data.decode(chunk.value, { stream: true });
    }
    return object(JSON.parse(input + data.decode()));
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    if (error instanceof WorkspaceError) throw error;
    throw new WorkspaceError("Send a valid UTF-8 JSON object.");
  } finally {
    reader.releaseLock();
  }
}

function response(data: unknown, status = 200) {
  return Response.json(data, { headers: noCache, status });
}

function invalidToken(): never {
  throw new WorkspaceError("A valid sensor credential is required.", 401);
}

export async function ingestSensor(request: Request) {
  try {
    checkAccountTransport(request);
    const token = bearer(request);
    if (!token.startsWith(sensorTokenPrefix) || !/^[\w-]{43}$/.test(token.slice(sensorTokenPrefix.length))) invalidToken();
    const input = await sensorInput(request);
    if (Object.keys(input).some(key => !["sensorId", "readings", "mode"].includes(key))) {
      throw new WorkspaceError("Use only sensorId, readings and optional mode.");
    }
    if (input.mode !== undefined && input.mode !== "test") throw new WorkspaceError("The supported mode is test.");
    const sensorId = requiredText(input, "sensorId");
    const tokenDigest = digest(token);
    const test = input.mode === "test";
    const verify: NonNullable<Parameters<typeof readWorkspace>[0]> = (workspace, metadata) => {
      const expected = metadata.get(sensorDigestKey(sensorId));
      if (!expected || !sameSecret(expected, tokenDigest)) invalidToken();
      const sensor = workspace.sensorConnections.find(item => item.id === sensorId);
      if (!sensor) invalidToken();
      if (sensor.state !== "active" || !sensorIngestionEnabled(workspace, sensor.propertyId)) {
        throw new WorkspaceError("Automated ingestion is paused for this sensor or property.", 403);
      }
    };
    let counts = { added: 0, duplicates: 0 };
    const accept = (workspace: Awaited<ReturnType<typeof readWorkspace>>) => {
      const sensor = workspace.sensorConnections.find(item => item.id === sensorId)!;
      const property = workspace.properties.find(item => item.id === sensor.propertyId)!;
      // Device probes validate the submission without revealing which instants are on file.
      const batch = test ? previewSensorBatch({ readings: [] }, sensor, input.readings) : recordSensorBatch(workspace, property, sensor, input.readings);
      counts = { added: batch.added, duplicates: batch.duplicates };
    };
    if (test) {
      await readWorkspace((workspace, metadata) => {
        verify(workspace, metadata);
        accept(workspace);
      });
    } else await writeWorkspaceChange(accept, verify);
    return response({ ...counts, test }, !test && counts.added ? 201 : 200);
  } catch (error) {
    return accessFailure(error);
  }
}

export async function previewSensorImport(request: Request) {
  try {
    checkAccountTransport(request);
    const input = await sensorInput(request);
    const propertyId = requiredText(input, "propertyId");
    const sensorId = requiredText(input, "sensorId");
    let result: ReturnType<typeof previewSensorBatch> | undefined;
    await readWorkspace((workspace, metadata) => {
      resolveAccess(request, metadata, "write");
      const sensor = scopedSensor(workspace, propertyId, sensorId);
      result = previewSensorBatch(workspace, sensor, input.readings);
    });
    return response(result);
  } catch (error) {
    return accessFailure(error);
  }
}

export async function getSensorTokenStatus(request: Request) {
  try {
    checkAccountTransport(request);
    const { searchParams } = new URL(request.url);
    const query = Object.fromEntries(searchParams);
    const propertyId = requiredText(query, "propertyId");
    const sensorId = requiredText(query, "sensorId");
    let active = false;
    await readWorkspace((workspace, metadata) => {
      resolveAccess(request, metadata, "owner");
      scopedSensor(workspace, propertyId, sensorId);
      active = metadata.has(sensorDigestKey(sensorId));
    });
    return response({ active });
  } catch (error) {
    return accessFailure(error);
  }
}

export async function updateSensorToken(request: Request) {
  try {
    checkAccountTransport(request);
    const input = await sensorInput(request);
    const propertyId = requiredText(input, "propertyId");
    const sensorId = requiredText(input, "sensorId");
    const action = requiredText(input, "action");
    if (action !== "issue" && action !== "revoke") throw new WorkspaceError("Choose issue or revoke for the credential.");
    const token = action === "issue" ? sensorTokenPrefix + randomToken() : undefined;
    const key = sensorDigestKey(sensorId);
    await writeWorkspaceChange(async (workspace, database) => {
      scopedSensor(workspace, propertyId, sensorId);
      if (token) await putMetadata(database, key, digest(token));
      else await database.run("DELETE FROM workspace_metadata WHERE key = ?", key);
    }, (_workspace, metadata) => {
      resolveAccess(request, metadata, "owner");
    });
    return response({ active: !!token, token });
  } catch (error) {
    return accessFailure(error);
  }
}
